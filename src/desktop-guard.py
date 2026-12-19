"""Non-focusing XWayland indicator. Only the stop button accepts input."""
import sys
import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
from gi.repository import Gdk, GLib, Gtk

display = Gdk.Display.get_default()
windows = []
css = Gtk.CssProvider()
css.load_from_data(b"""
.edge { background: #238aff; }
button.stop { background: #0c407f; color: white; border: 2px solid #53aeff;
 border-radius: 0; padding: 8px 18px; font: bold 15px Sans; box-shadow: none; }
button.stop:hover { background: #a32038; border-color: #ff8296; }
""")
Gtk.StyleContext.add_provider_for_screen(Gdk.Screen.get_default(), css, 800)


def stop(*_):
    print("stop", flush=True)


def popup(x, y, w, h, button=False):
    win = Gtk.Window(type=Gtk.WindowType.POPUP)
    win.set_title("Harness Stop" if button else "Harness Edge")
    win.set_accept_focus(False)
    win.set_keep_above(True)
    win.move(x, y)
    win.set_default_size(w, h)
    if button:
        control = Gtk.Button(label="■   Harness  ·  Доступ к ПК   |   Остановить и отозвать доступ")
        control.get_style_context().add_class("stop")
        control.connect("clicked", stop)
        win.add(control)
    else:
        win.get_style_context().add_class("edge")
        win.realize()
        win.get_window().set_pass_through(True)
    win.show_all()
    windows.append(win)


def render(*_):
    while windows:
        windows.pop().destroy()
    for i in range(display.get_n_monitors()):
        g = display.get_monitor(i).get_geometry()
        x, y, w, h = g.x, g.y, g.width, g.height
        popup(x, y, w, 5)
        popup(x, y+h-5, w, 5)
        popup(x, y+5, 5, h-10)
        popup(x+w-5, y+5, 5, h-10)
        popup(x+(w-550)//2, y+36, 550, 44, True)
    if not windows:
        stop()


def ready():
    display.sync()
    if all(w.get_mapped() and w.get_window().is_viewable() for w in windows):
        print("ready", flush=True)
    else:
        stop()
    return False


def closed(*_):
    Gtk.main_quit()
    return False


GLib.io_add_watch(sys.stdin, GLib.IO_HUP | GLib.IO_ERR | GLib.IO_IN, closed)
Gdk.Screen.get_default().connect("monitors-changed", render)
render()
GLib.timeout_add(100, ready)
Gtk.main()
