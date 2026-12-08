"""Session-scoped Wayland screen capture and input through XDG Desktop Portal."""

import base64
import json
import os
import sys
import uuid

import gi
gi.require_version("Gst", "1.0")
from gi.repository import Gio, GLib, Gst

SERVICE = "org.freedesktop.portal.Desktop"
OBJECT = "/org/freedesktop/portal/desktop"
REMOTE = "org.freedesktop.portal.RemoteDesktop"
SCREEN = "org.freedesktop.portal.ScreenCast"
REQUEST = "org.freedesktop.portal.Request"
SESSION = "org.freedesktop.portal.Session"
V = GLib.Variant


class Desktop:
    def __init__(self):
        Gst.init(None)
        self.bus = Gio.bus_get_sync(Gio.BusType.SESSION)
        self.session = None
        self.pipeline = None
        self.fd = None
        self.size = None
        self.frame_size = None
        self.closed_signal = None

    def call(self, interface, name, args, destination=OBJECT):
        return self.bus.call_sync(SERVICE, destination, interface, name, args, None,
                                  Gio.DBusCallFlags.NONE, 10_000, None)

    def request(self, interface, method, signature, args, options):
        token = "harness_" + uuid.uuid4().hex
        sender = self.bus.get_unique_name()[1:].replace(".", "_")
        route = f"{OBJECT}/request/{sender}/{token}"
        loop = GLib.MainLoop()
        results = []

        def response(_bus, _sender, _path, _interface, _signal, value):
            results.append(value.unpack())
            loop.quit()

        def expire():
            loop.quit()
            return GLib.SOURCE_REMOVE

        subscription = self.bus.signal_subscribe(
            SERVICE, REQUEST, "Response", route, None,
            Gio.DBusSignalFlags.NONE, response,
        )
        timer = GLib.timeout_add_seconds(90, expire)
        try:
            handle, = self.call(interface, method, V(signature, (
                *args, {**options, "handle_token": V("s", token)},
            ))).unpack()
            if handle != route:
                raise RuntimeError("The desktop portal returned an unexpected request.")
            loop.run()
            if not results:
                self.call(REQUEST, "Close", None, route)
                raise RuntimeError("Desktop access timed out.")
            code, result = results[0]
            if code:
                raise RuntimeError("Desktop access was not approved.")
            return result
        finally:
            self.bus.signal_unsubscribe(subscription)
            source = GLib.MainContext.default().find_source_by_id(timer)
            if source:
                source.destroy()

    def start(self):
        try:
            created = self.request(REMOTE, "CreateSession", "(a{sv})", (), {
                "session_handle_token": V("s", "harness_" + uuid.uuid4().hex),
            })
            self.session = created["session_handle"]
            self.closed_signal = self.bus.signal_subscribe(
                SERVICE, SESSION, "Closed", self.session, None,
                Gio.DBusSignalFlags.NONE, self.session_closed,
            )
            self.request(REMOTE, "SelectDevices", "(oa{sv})", (self.session,), {
                "types": V("u", 3), "persist_mode": V("u", 0),
            })
            self.request(SCREEN, "SelectSources", "(oa{sv})", (self.session,), {
                "types": V("u", 1), "multiple": V("b", False), "cursor_mode": V("u", 2),
            })
            result = self.request(REMOTE, "Start", "(osa{sv})", (self.session, ""), {})
            if not result.get("streams"):
                raise RuntimeError("No screen was shared.")
            self.devices = result.get("devices", 0)
            self.node, properties = result["streams"][0]
            self.size = properties.get("logical_size") or properties.get("size")
            details, fds = self.bus.call_with_unix_fd_list_sync(
                SERVICE, OBJECT, SCREEN, "OpenPipeWireRemote", V("(oa{sv})", (self.session, {})),
                None, Gio.DBusCallFlags.NONE, 10_000, None, None,
            )
            self.fd = fds.get(details.unpack()[0])
            self.pipeline = Gst.parse_launch(
                f"pipewiresrc fd={self.fd} path={self.node} keepalive-time=150 ! "
                "videoconvert ! jpegenc quality=68 ! appsink name=frames drop=true max-buffers=1 sync=false"
            )
            self.pipeline.set_state(Gst.State.PLAYING)
        except Exception:
            self.close()
            raise

    def frame(self):
        if not self.pipeline:
            raise RuntimeError("Enable desktop access in Harness first.")
        sample = self.pipeline.get_by_name("frames").emit("try-pull-sample", 5 * Gst.SECOND)
        if not sample:
            raise RuntimeError("The portal did not deliver a screen frame.")
        caps = sample.get_caps().get_structure(0)
        self.frame_size = (caps.get_value("width"), caps.get_value("height"))
        buffer = sample.get_buffer()
        data = buffer.extract_dup(0, buffer.get_size())
        if len(data) > 4_000_000:
            raise RuntimeError("The screen frame exceeds the configured image size.")
        return {"width": self.frame_size[0], "height": self.frame_size[1],
                "image": base64.b64encode(data).decode("ascii")}

    def click(self, x, y):
        if not self.session or not self.frame_size or not self.devices & 2:
            raise RuntimeError("Share the desktop and capture a fresh frame before clicking.")
        width, height = self.frame_size
        if not (0 <= x < width and 0 <= y < height):
            raise RuntimeError("Pointer coordinates are outside the shared frame.")
        logical_width, logical_height = self.size or self.frame_size
        self.call(REMOTE, "NotifyPointerMotionAbsolute", V("(oa{sv}udd)", (
            self.session, {}, self.node, x * logical_width / width, y * logical_height / height,
        )))
        try:
            self.call(REMOTE, "NotifyPointerButton", V("(oa{sv}iu)", (self.session, {}, 272, 1)))
        finally:
            self.call(REMOTE, "NotifyPointerButton", V("(oa{sv}iu)", (self.session, {}, 272, 0)))
        self.frame_size = None

    def type_text(self, text):
        if not self.session or not self.devices & 1:
            raise RuntimeError("Keyboard permission is unavailable.")
        for character in text:
            code = ord(character)
            keysym = code if code <= 255 else (0x01000000 | code)
            try:
                self.call(REMOTE, "NotifyKeyboardKeysym", V("(oa{sv}iu)", (self.session, {}, keysym, 1)))
            finally:
                self.call(REMOTE, "NotifyKeyboardKeysym", V("(oa{sv}iu)", (self.session, {}, keysym, 0)))
        self.frame_size = None

    def session_closed(self, *_):
        self.session = None
        self.close()

    def close(self):
        if self.closed_signal is not None:
            self.bus.signal_unsubscribe(self.closed_signal)
            self.closed_signal = None
        self.frame_size = None
        if self.pipeline:
            self.pipeline.set_state(Gst.State.NULL)
            self.pipeline = None
        if self.fd is not None:
            try:
                os.close(self.fd)
            except OSError:
                pass
            self.fd = None
        if self.session:
            try:
                self.call(SESSION, "Close", None, self.session)
            except GLib.Error:
                pass
            self.session = None


def main():
    desktop = Desktop()
    try:
        for line in sys.stdin:
            try:
                context = GLib.MainContext.default()
                while context.pending():
                    context.iteration(False)
                task = json.loads(line)
                action = task["action"]
                result = None
                if action == "start":
                    desktop.start()
                elif action == "frame":
                    result = desktop.frame()
                elif action == "click":
                    desktop.click(task["x"], task["y"])
                elif action == "type":
                    desktop.type_text(task["text"])
                elif action == "status":
                    result = desktop.session is not None
                elif action == "stop":
                    desktop.close()
                else:
                    raise RuntimeError("Unknown desktop action.")
                print(json.dumps({"ok": True, "value": result}), flush=True)
            except (GLib.Error, OSError, RuntimeError, ValueError) as error:
                print(json.dumps({"ok": False, "error": str(error)}), flush=True)
    finally:
        desktop.close()


if __name__ == "__main__":
    main()
