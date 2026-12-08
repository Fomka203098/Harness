const { spawn } = require('node:child_process');
const { open, realpath, stat } = require('node:fs/promises');
const { constants, existsSync, readFileSync } = require('node:fs');
const { app, dialog } = require('electron');
const { createInterface } = require('node:readline');
const path = require('node:path');

const workspaces = new Map();
const bwrap = '/usr/bin/bwrap';
const python = '/usr/bin/python3';

function inside(root, file) {
  const relative = path.relative(root, file);
  return relative !== '..' && !relative.startsWith('..' + path.sep) && !path.isAbsolute(relative);
}

async function directoryGrant(directory) {
  const root = await realpath(directory);
  const home = app.getPath('home');
  const profile = await realpath(app.getPath('userData'));
  const protectedRoots = [profile, app.getPath('appData'), ...['.ssh', '.gnupg', '.codex', '.local/share/keyrings'].map((name) => path.join(home, name))];
  if (inside(root, home) || protectedRoots.some((entry) => inside(entry, root) || inside(root, entry))
    || ['/dev', '/proc', '/sys', '/run', '/etc', '/usr', '/boot'].some((entry) => inside(entry, root))) {
    throw new Error('Системные каталоги и хранилища аккаунтов недоступны.');
  }
  const info = await stat(root);
  if (!info.isDirectory()) throw new Error('Путь должен указывать на папку.');
  return { root, device: info.dev, inode: info.ino };
}

async function chooseWorkspace(window, project) {
  const selected = await dialog.showOpenDialog(window, {
    title: 'Выбери рабочую папку проекта',
    properties: ['openDirectory'],
  });
  if (selected.canceled) return workspace(project);
  const grant = await directoryGrant(selected.filePaths[0]);
  const permissions = await dialog.showMessageBox(window, {
    type: 'question',
    title: 'Доступ к рабочей папке',
    message: 'Разрешить агенту работать в этой папке?',
    detail: grant.root + '\n\nТекст файлов, которые агент прочитает в ходе задачи, может быть отправлен ChatGPT. Запись и запуск команд регулируются режимом доступа текущего чата.',
    buttons: ['Разрешить до закрытия Harness', 'Отмена'],
    defaultId: 1,
    cancelId: 1,
    noLink: true,
  });
  if (permissions.response === 0) workspaces.set(project, grant);
  return workspace(project);
}

function workspace(project) {
  return workspaces.get(project)?.root ?? null;
}

function revokeWorkspace(project) {
  workspaces.delete(project);
}

function workspaceAvailable() {
  return process.platform === 'linux' && existsSync(bwrap) && existsSync(python);
}

async function sandbox(grant, argv, { input = '', write = false, raw = false, signal } = {}) {
  const directory = await open(grant.root, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
  try {
    const info = await directory.stat();
    if (info.dev !== grant.device || info.ino !== grant.inode) return 'The selected workspace has changed.';
    signal?.throwIfAborted();
    return await runSandbox(directory.fd, argv, { input, write, raw, signal });
  } finally {
    await directory.close();
  }
}

function runSandbox(fd, argv, { input, write, raw, signal }) {
  const args = [
    '--unshare-all', '--unshare-user', '--disable-userns', '--die-with-parent', '--new-session',
    '--cap-drop', 'ALL', '--clearenv',
    '--ro-bind', '/usr', '/usr',
    '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib',
    '--symlink', 'usr/lib64', '/lib64',
    '--dev', '/dev', '--proc', '/proc', '--tmpfs', '/tmp',
    '--setenv', 'PATH', '/usr/bin:/bin', '--setenv', 'HOME', '/tmp',
    '--setenv', 'LANG', 'C.UTF-8', '--setenv', 'GIT_CONFIG_NOSYSTEM', '1',
    write ? '--bind-fd' : '--ro-bind-fd', '3', '/workspace',
    '--chdir', '/workspace', '--', ...argv,
  ];
  return new Promise((resolve, reject) => {
    let output = '';
    let reason = '';
    const child = spawn(bwrap, args, { stdio: ['pipe', 'pipe', 'pipe', fd], signal, killSignal: 'SIGKILL' });
    const timer = setTimeout(() => {
      reason = 'The isolated command timed out.';
      child.kill('SIGKILL');
    }, 20_000);
    function consume(chunk) {
      output += chunk;
      if (output.length > 150_000) {
        reason = 'The isolated command exceeded the output limit.';
        child.kill('SIGKILL');
      }
    }
    child.stdout.setEncoding('utf8').on('data', consume);
    child.stderr.setEncoding('utf8').on('data', consume);
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once('close', (code) => {
      clearTimeout(timer);
      if (signal?.aborted) {
        reject(signal.reason);
        return;
      }
      const text = output.trim().slice(0, 50_000);
      if (reason) resolve(reason);
      else if (code === 0) resolve(raw ? output.slice(0, 50_000) : text || 'Completed.');
      else resolve('Action failed: ' + (text || 'workspace isolation unavailable'));
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

function desktopAvailable() {
  return process.platform === 'linux' && process.env.XDG_SESSION_TYPE === 'wayland' && existsSync(python);
}

let desktop = null;
let desktopReady = false;

function desktopCommand(input, signal) {
  const session = desktop;
  if (!session || session.pending) return Promise.reject(new Error('Управление экраном недоступно или уже занято.'));
  return new Promise((resolve, reject) => {
    function cleanup() {
      signal?.removeEventListener('abort', abort);
      session.pending = null;
    }
    function abort() {
      closeDesktop();
    }
    session.pending = {
      done(result) {
        cleanup();
        if (result.ok) resolve(result.value);
        else reject(new Error(result.error));
      },
      broken() {
        cleanup();
        reject(new Error('Сеанс управления экраном закрыт.'));
      },
    };
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) {
      abort();
      return;
    }
    session.child.stdin.write(JSON.stringify(input) + '\n');
  });
}

async function startDesktop() {
  if (desktopReady) return true;
  if (desktop) return false;
  if (!desktopAvailable()) throw new Error('На этой системе портал Wayland недоступен.');
  const child = spawn(python, ['-I', path.join(__dirname, 'desktop-portal.py')], {
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const session = { child, pending: null };
  desktop = session;
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    try {
      session.pending?.done(JSON.parse(line));
    } catch {
      closeDesktop();
    }
  });
  const closed = () => {
    session.pending?.broken();
    if (desktop === session) {
      desktop = null;
      desktopReady = false;
    }
  };
  child.on('error', closed);
  child.stdin.on('error', closed);
  child.on('close', closed);
  try {
    await desktopCommand({ action: 'start' });
    desktopReady = true;
    return true;
  } catch (error) {
    closeDesktop();
    throw error;
  }
}

async function desktopStatus() {
  if (desktopReady && desktop && !desktop.pending) {
    try {
      if (!await desktopCommand({ action: 'status' })) closeDesktop();
    } catch {
      closeDesktop();
    }
  }
  return desktopReady;
}

function closeDesktop() {
  const session = desktop;
  desktop = null;
  desktopReady = false;
  session?.pending?.broken();
  session?.child.kill();
}

const fields = (...names) => Object.fromEntries(names.map((name) => [name, { type: 'string' }]));
const tool = (name, description, properties = {}) => ({
  type: 'function', name, description, strict: true,
  parameters: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false },
});
const files = [
  tool('list', 'List entries in a directory of the approved workspace. Use . for its root.', fields('path')),
  tool('read', 'Read a UTF-8 text file in the approved workspace.', fields('path')),
  tool('write', 'Replace or create a UTF-8 file in the approved workspace. Harness enforces the current chat permissions.', fields('path', 'text')),
  tool('terminal', 'Run a shell command in the approved workspace with read-only files, isolated temporary storage and no network. Harness enforces the current chat permissions.', fields('command')),
];
const systemFolders = ['desktop', 'documents', 'downloads'];
const hostTerminal = tool('host_terminal',
  'Execute one real shell command on the user’s Linux PC in the named folder. Use desktop for Рабочий стол/Desktop even without a project folder. Use relative paths from the selected folder, and writable=true when creating or changing files. Harness asks for approval unless the current chat already has permission. Prefer creating new files without overwriting existing ones.', {
    folder: { type: 'string', enum: ['project', ...systemFolders] },
    command: { type: 'string' },
    writable: { type: 'boolean' },
  });
const screen = [
  tool('screen', 'Request a current screenshot of the user-shared desktop. Requires approval to send the image to ChatGPT.'),
  tool('click', 'Click one position in the latest approved screenshot, in its pixel coordinates. Requires a separate approval.', {
    x: { type: 'integer' }, y: { type: 'integer' }, target: { type: 'string' },
  }),
  tool('type_text', 'Type literal text into the currently focused desktop field. Harness enforces the current chat permissions. Use no shortcuts or newlines.', fields('text', 'target')),
];

function approvedTools(project) {
  const tools = [];
  if (workspaceAvailable()) {
    tools.push(hostTerminal);
    if (workspace(project)) tools.push(...files);
  }
  if (desktopReady) tools.push(...screen);
  return tools;
}

async function confirm(window, signal, message, detail) {
  if (signal.aborted || window.isDestroyed()) return false;
  const request = await dialog.showMessageBox(window, {
    signal, type: 'question', title: 'Разрешение Harness', message, detail,
    buttons: ['Разрешить один раз', 'Запретить'], cancelId: 1, defaultId: 1, noLink: true,
  });
  return request.response === 0 && !signal.aborted;
}

function validRelative(file) {
  return typeof file === 'string' && file.length > 0 && file.length <= 512
    && !path.isAbsolute(file) && !file.split('/').includes('..') && !/[\x00-\x1f\x7f]/.test(file);
}

function safeLabel(label) {
  return typeof label === 'string' ? label.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ').slice(0, 180) : '';
}

async function runApprovedCommand({ window, signal, project, grant, folder, command, writable = false, autoApprove }) {
  if (typeof command !== 'string' || !command.trim() || command.length > 2000 || command.includes('\0')) {
    return 'Invalid shell command.';
  }
  const projectFolder = folder === 'project';
  if (!projectFolder && !systemFolders.includes(folder)) return 'Unknown system folder.';
  let target = grant;
  if (!projectFolder) {
    try {
      target = await directoryGrant(app.getPath(folder));
    } catch {
      return 'The requested system folder is missing or unavailable.';
    }
  }
  if (!target || (projectFolder && target !== workspaces.get(project))) return 'Project access was revoked or not granted.';

  const displayedCommand = command.replace(/[\p{Cf}\x00-\x08\x0b-\x1f\x7f]/gu,
    (character) => '\\u{' + character.codePointAt(0).toString(16) + '}');
  const access = writable ? 'Команда сможет менять файлы в этой папке.' : 'Папка доступна только для чтения.';
  const detail = target.root + '\n' + access + ' Сеть отключена. Результат команды получит ChatGPT.\n\n' + displayedCommand;
  if (!autoApprove() && !await confirm(window, signal, 'Запустить команду на компьютере?', detail)) return 'The user denied this command.';
  if (projectFolder && target !== workspaces.get(project)) return 'Project access was revoked.';
  return sandbox(target, ['/bin/sh', '-c', command], { write: writable, signal });
}

function toolRunner({ window, project, signal, autoApprove = () => false }) {
  const grant = workspaces.get(project);
  let frame = null;
  return async (name, args) => {
    if (signal.aborted) throw signal.reason;
    if (name === 'host_terminal') {
      if (!workspaceAvailable() || typeof args.writable !== 'boolean') return 'The local terminal is unavailable.';
      return runApprovedCommand({ window, project, signal, grant,
        folder: args.folder, command: args.command, writable: args.writable, autoApprove });
    }
    if (files.some((item) => item.name === name)) {
      if (!grant || grant !== workspaces.get(project)) return 'Project access was revoked.';
      if (name === 'terminal') {
        return runApprovedCommand({ window, project, signal, grant, folder: 'project', command: args.command, autoApprove });
      }
      if (!validRelative(args.path)) return 'Use a relative path inside the project directory.';
      const write = name === 'write';
      if (write) {
        if (typeof args.text !== 'string' || args.text.length > 60_000) return 'Invalid file content.';
        const detail = path.join(grant.root, args.path) + '\n\n' + args.text.slice(0, 2800)
          + (args.text.length > 2800 ? '\n…' : '');
        if (!autoApprove() && !await confirm(window, signal, 'Записать файл проекта?', detail)) return 'The user denied this write.';
        if (grant !== workspaces.get(project)) return 'Project access was revoked.';
      }
      return sandbox(grant, [python, '-I', '-c', workspaceHelper], {
        input: JSON.stringify({ action: name, path: args.path, text: args.text }), write, raw: name === 'read', signal,
      });
    }

    if (!desktopReady) return 'Desktop access is disabled.';
    if (name === 'screen') {
      frame = null;
      if (!await confirm(window, signal, 'Показать экран ChatGPT?',
        'Harness сделает один снимок монитора, выбранного в настройках Wayland, и отправит его ChatGPT для этой задачи.')) return 'The user denied the screenshot.';
      const screenshot = await withoutWindow(window, () => desktopCommand({ action: 'frame' }, signal), signal);
      frame = { width: screenshot.width, height: screenshot.height, time: Date.now() };
      return [
        { type: 'input_text', text: 'Approved screen frame: ' + frame.width + ' × ' + frame.height + ' pixels.' },
        { type: 'input_image', image_url: 'data:image/jpeg;base64,' + screenshot.image, detail: 'auto' },
      ];
    }
    if (name === 'click') {
      const { x, y } = args;
      if (!frame || Date.now() - frame.time > 90_000 || !Number.isInteger(x) || !Number.isInteger(y)
        || x < 0 || y < 0 || x >= frame.width || y >= frame.height) return 'Capture a fresh screenshot before clicking.';
      frame = null;
      const detail = x + ', ' + y + '\nЦель по описанию агента: ' + safeLabel(args.target);
      if (!await confirm(window, signal, 'Кликнуть на общем экране?', detail)) return 'The user denied this click.';
      await withoutWindow(window, () => desktopCommand({ action: 'click', x, y }, signal), signal);
      return 'Click sent.';
    }
    if (name === 'type_text') {
      frame = null;
      if (typeof args.text !== 'string' || !args.text || Array.from(args.text).length > 160
        || /[\p{Cc}\p{Cf}]/u.test(args.text)) return 'Only single-line text up to 160 characters is supported.';
      const detail = 'Поле по описанию агента: ' + safeLabel(args.target) + '\n\n' + args.text;
      if (!await confirm(window, signal, 'Напечатать текст в активном поле?', detail)) return 'The user denied typing.';
      await withoutWindow(window, () => desktopCommand({ action: 'type', text: args.text }, signal), signal);
      return 'Text input sent.';
    }
    return 'Unknown tool.';
  };
}

async function withoutWindow(window, action, signal) {
  window.minimize();
  try {
    await new Promise((resolve) => setTimeout(resolve, 350));
    if (signal.aborted) throw signal.reason;
    return await action();
  } finally {
    if (!window.isDestroyed()) window.restore();
  }
}

const workspaceHelper = readFileSync(path.join(__dirname, 'workspace-helper.py'), 'utf8');

module.exports = {
  chooseWorkspace, workspace, revokeWorkspace, workspaceAvailable, approvedTools, toolRunner,
  browse: (project, action, file) => {
    if (!workspace(project) || !['list', 'read'].includes(action)) throw new Error('Workspace unavailable.');
    return toolRunner({ project, signal: AbortSignal.timeout(10_000) })(action, { path: file });
  },
  startDesktop, closeDesktop, desktopAvailable, desktopStatus,
};
