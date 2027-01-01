import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { _electron } from 'playwright-core';
import { findVsCode, ok, ROOT } from './support.mjs';

/** Opens a repository and its README in a separate VS Code, with the extension and a profile inside `D`. */
export async function openVsCode(D, dir) {
  mkdirSync(join(D, 'ud/User'), { recursive: true });
  writeFileSync(
    join(D, 'ud/User/settings.json'),
    JSON.stringify({
      'security.workspace.trust.enabled': false,
      'telemetry.telemetryLevel': 'off',
      'update.mode': 'none',
      'workbench.startupEditor': 'none',
      'window.dialogStyle': 'custom',
      'window.menuStyle': 'custom',
      'files.simpleDialog.enable': true,
      'extensions.autoUpdate': false,
      'extensions.ignoreRecommendations': true,
      'workbench.secondarySideBar.defaultVisibility': 'hidden',
      'chat.disableAIFeatures': true,
      'window.restoreWindows': 'none',
      'files.hotExit': 'off',
    }),
  );
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(VSCODE|ELECTRON)_/.test(k)) delete env[k];
  let app;
  /** Closing normally can wait forever for an answer about unsaved changes, and nothing here is worth keeping. */
  const quit = () => {
    app?.process().kill('SIGKILL');
    process.exit();
  };
  setTimeout(() => {
    ok('finishes in time', false);
    quit();
  }, 150_000);
  app = await _electron.launch({
    executablePath: findVsCode(),
    env,
    args: [
      `--user-data-dir=${D}/ud`,
      `--extensions-dir=${D}/ext`,
      `--extensionDevelopmentPath=${join(ROOT, 'dist-vscode')}`,
      '--new-window',
      // Ubuntu doesn't let programs set up their own sandbox. Only our own files are opened here.
      ...(process.platform === 'linux' ? ['--no-sandbox'] : []),
      // Reading the shell's settings can be slow, and the message about it covers the page.
      '--force-disable-user-env',
      '--disable-gpu',
      '--skip-welcome',
      '--skip-release-notes',
      // Keeps the page drawing while another window covers it. Clicks wait for that.
      '--disable-backgrounding-occluded-windows',
      '--disable-renderer-backgrounding',
      '--disable-features=CalculateNativeWinOcclusion,MacWebContentsOcclusion',
      dir,
      `${dir}/README.md`,
    ],
    timeout: 30000,
  });
  const page = await app.firstWindow();
  // Shown when VS Code starts slowly. It covers the canvas, so a card dragged there would never be dropped.
  await page.evaluate(() => {
    const hide = () => {
      for (const toast of document.querySelectorAll('.notification-toast-container'))
        if (toast.textContent.includes('Extension host did not start')) toast.style.display = 'none';
    };
    new MutationObserver(hide).observe(document, { childList: true, subtree: true, characterData: true });
    hide();
  });
  // As small as the screen of GitHub's Macs, so a test that passes here doesn't fail there.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].setBounds({ width: 1024, height: 700 }));
  return { page, quit };
}
