import type { AppColors } from '@/constants/Colors'

export function toolsCss(colors: AppColors) {
  return `
    .ribbon-btn.is-swatch::before {
      content: ''; width: 24px; height: 24px; border-radius: 6px;
      background: var(--swatch); border: 1px solid rgba(0,0,0,.15);
    }
    .ribbon-btn.is-swatch.is-active::before { outline: 2px solid ${colors.primary}; outline-offset: 2px; }
    #note-tools {
      flex: none; padding: 5px 7px; background: ${colors.card}; color: ${colors.text};
      font: 14px system-ui,sans-serif; border-top: 1px solid ${colors.border};
    }
    #note-tools .tools-row { display:flex; gap: 4px; align-items:center; justify-content:space-between; }
    #note-tools .tools-row + .tools-row { margin-top: 6px; }
    #note-tools button, #note-tools input {
      background: ${colors.cardMuted}; color: ${colors.text}; border-radius: 9px; padding: 7px;
      min-height: 39px; border: 1px solid ${colors.border}; font: inherit;
    }
    #note-tools input { min-width: 0; flex: 1; font-size: 16px; }
    #note-tools input::placeholder { color: ${colors.textMuted}; }
    #note-tools button { min-width: 38px; font-weight: 600; color: ${colors.primary}; }
    #note-tools button:disabled { opacity: .45; }
    #note-tools button:only-child { background: none; margin: auto; min-height: 28px; padding: 3px 8px; border: none; }
    #note-tools .note-outline { max-height: 38vh; overflow-y: auto; margin: 6px 0; }
    #note-tools .note-outline button { display: block; width: 100%; text-align: left; background: none; border: none; }
    #editor .note-match { background: #ffcf5e !important; color: #1f1b13 !important; outline: 1px solid #c68600; }
    @media(max-width: 360px) { .ribbon-tab { padding-inline: 6px; gap: 3px; } }
    @media(max-height: 300px) { .ribbon-group-label { display: none; } }
  `
}
