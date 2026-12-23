import '@fontsource-variable/noto-sans-sc/index.css';
import '@fontsource-variable/noto-serif-sc/index.css';
import '@fontsource/barlow-condensed/500.css';
import '@fontsource/barlow-condensed/600.css';
import '@fontsource/barlow-condensed/700.css';
import './style.css';

import { BOATS, type BoatId } from './game/boats/specs';
import { Game } from './game/Game';
import { loadSettings } from './game/settings';
import { UI } from './game/UI';

declare global {
  interface Window {
    __fushan?: Game;
    fushanDesktop?: { quit?: () => void; platform?: string };
  }
}

function showFatal(message: string): void {
  const el = document.getElementById('fatal');
  if (!el) return;
  el.textContent = message;
  el.classList.remove('hidden');
}

async function boot(): Promise<void> {
  try {
    // Canvas-drawn signage and sail graphics need the fonts available up front.
    if (document.fonts) {
      const loads = [
        document.fonts.load('700 64px "Barlow Condensed"'),
        document.fonts.load('600 64px "Barlow Condensed"'),
        document.fonts.load('500 48px "Barlow Condensed"'),
        document.fonts.load('700 48px "Noto Serif SC Variable"', '青岛国际帆船中心 逐风 浮山湾 向海而生'),
        document.fonts.load('500 32px "Noto Sans SC Variable"', '青岛奥帆中心 码头安全须知 真风 顶风禁区'),
      ];
      await Promise.race([
        Promise.allSettled(loads),
        new Promise((resolve) => window.setTimeout(resolve, 3200)),
      ]);
    }

    const settings = loadSettings();
    let game: Game | null = null;
    let uiRef: UI | null = null;

    const ui: UI = new UI(settings, {
      onSail: () => {
        game?.startSailing();
      },
      onPreviewBoat: (id: BoatId) => {
        game?.onPreviewBoat(id);
      },
      onSeaChange: () => {
        game?.onSeaChange();
      },
      onQualityChange: (q) => {
        game?.onQualityChange(q);
      },
      onVolumeChange: (v) => {
        game?.audio.setVolume(v);
      },
      onToggleMute: () => {
        if (!game) return settings.muted;
        game.audio.unlock();
        const muted = game.audio.toggleMute();
        settings.muted = muted;
        return muted;
      },
      onPauseChange: (paused) => {
        game?.onPauseChange(paused);
      },
      onCameraCycle: () => {
        game?.cycleCamera();
      },
      onCameraReset: () => {
        if (game && game.mode === 'sailing') {
          game.cameraRig.resetOrbit();
          game.audio.cue('click');
        }
      },
      onToggleTrim: () => (game ? game.toggleTrim() : uiRef?.autoTrim ?? settings.autoTrim),
      onToggleCrew: () => (game ? game.toggleCrew() : uiRef?.autoCrew ?? settings.autoCrew),
      onTack: () => {
        game?.requestTack();
      },
      onPhotoToggle: () => (game ? game.togglePhoto() : false),
      onRescue: () => {
        game?.rescue();
      },
      onBackToMenu: () => {
        game?.enterMenu();
      },
      onQuit: () => {
        if (window.fushanDesktop?.quit) window.fushanDesktop.quit();
        else window.close();
      },
    });

    uiRef = ui;
    game = new Game(ui);
    window.__fushan = game;
    await game.init((pct, text) => ui.setLoading(pct, text));
    ui.finishLoading();
    game.enterMenu();
    game.start();
  } catch (err) {
    console.error(err);
    const detail = err instanceof Error ? err.message : String(err);
    showFatal(
      `浮山湾暂时无法启航\n\n${detail}\n\n请确认设备支持 WebGL 2，并重新启动游戏。\n如果问题仍然存在，请尝试在设置中选择“流畅”画质。`,
    );
  }
}

void boot();

// Keep the bundle from tree-shaking exported boat data used by debugging tools.
void BOATS;
