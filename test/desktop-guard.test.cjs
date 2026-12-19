const test = require('node:test')
const assert = require('node:assert/strict')
const { DesktopGuard, stopDesktop } = require('../src/desktop-guard.cjs')
const { Library } = require('../src/library.cjs')
const { execFile } = require('node:child_process')
const execute = require('node:util').promisify(execFile)
const { runShell } = require('../src/shell.cjs')

function fixture() {
  const library = new Library(':memory:')
  const ids = ['one', 'two', 'idle'].map((name) => library.createChat(null, name))
  const tasks = new Map()
  for (const id of ids) {
    library.access(id, 'full')
    tasks.set(id, { control: new AbortController() })
  }
  return { library, tasks, ids }
}
test('emergency stop cancels active tasks and removes only their grants', () => {
  const { library, tasks, ids } = fixture()
  stopDesktop(ids.slice(0, 2), true, tasks, library)
  assert.deepEqual(
    ids.map((id) => library.access(id)),
    [undefined, undefined, 'full']
  )
  assert.deepEqual(
    ids.map((id) => tasks.get(id).control.signal.aborted),
    [true, true, false]
  )
})
test(
  'real desktop stop button interrupts a local process',
  { skip: !process.env.HARNESS_TEST_GUARD, timeout: 10000 },
  async (t) => {
    const { library, tasks, ids } = fixture()
    const guard = new DesktopGuard((active, revoke) => stopDesktop(active, revoke, tasks, library))
    t.after(() => ids.forEach((id) => guard.leave(id)))
    const signal = tasks.get(ids[0]).control.signal
    await guard.enter(ids[0], signal)
    await guard.enter(ids[1], tasks.get(ids[1]).control.signal)
    const pending = assert.rejects(runShell('sleep 15', process.cwd(), signal), { name: 'AbortError' })
    await execute('/usr/bin/python3', [
      '-I',
      '-c',
      `
import gi,sys
gi.require_version("Atspi","2.0")
from gi.repository import Atspi
app=next(a for a in Atspi.get_desktop(0) if a.get_process_id()==int(sys.argv[1]))
assert sum(w.get_name()=="Harness Edge" for w in app)>=4
button=next(w for w in app if w.get_name()=="Harness Stop")[0]
assert "Остановить" in button.get_name()
assert Atspi.Action.do_action(button,0)
`,
      String(guard.child.pid),
    ])
    await pending
    assert.deepEqual(
      ids.map((id) => library.access(id)),
      [undefined, undefined, 'full']
    )
    await assert.rejects(guard.enter(ids[0], signal), { name: 'AbortError' })
  }
)
