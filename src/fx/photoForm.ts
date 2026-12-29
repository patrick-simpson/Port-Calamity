// The form of photo mode (fx/photo.ts): its words and its styles. Nobody can open it before the game has begun, so it comes with
// the late panels (ui/latePanels.ts) and is no part of what a player waits for.

const LOOKS = ['None', 'Warm', 'Cool', 'Black and white', 'Faded film', 'High contrast', 'Paperwork sepia'];

export interface PhotoPage { html(lowTier: boolean): string; css: string }

const html = (lowTier: boolean): string => {
  const slider = (key: string, label: string, min: number, max: number, step: number, note = ''): string =>
    `<label class="ph-row"><span>${label}</span><input type="range" data-k="${key}" min="${min}" max="${max}" step="${step}"><output data-o="${key}"></output>${note}</label>`;
  return `<div class="ph-pad"></div><div class="ph-vig"></div>
<div class="ph-form">
  <div class="ph-hd"><b>PHOTO PERMIT</b><span>Form P-2</span></div>
  <div class="ph-ch"></div><div class="ph-res"></div>
  ${slider('fov', 'Field of view', 15, 100, 1)}
  ${lowTier ? '<div class="ph-note">Depth of field needs quality Medium or High.</div>' : `${slider('dof', 'Depth of field', 0, 1, 0.05)}${slider('focus', 'Focus distance', 0, 1, 0.005)}`}
  ${slider('exposure', 'Exposure', -2, 2, 0.1)}
  <label class="ph-row"><span>Film look</span><select data-k="look">${LOOKS.map((l, i) => `<option value="${i}">${l}</option>`).join('')}</select></label>
  ${slider('vignette', 'Vignette', 0, 1, 0.05)}
  ${lowTier ? '' : slider('grain', 'Grain', 0, 1, 0.05)}
  ${slider('hour', 'Time of day', 0, 23.75, 0.25)}
  <label class="ph-row ph-check"><span>Hide Dess</span><input type="checkbox" data-k="hide"></label>
  <div class="ph-album"></div>
  <div class="ph-btns"><button class="ph-snap">Snap</button><button class="ph-save">Save photo</button><button class="ph-done">Done</button></div>
  <div class="ph-ft">WASD fly, E/Q up and down, drag to look, wheel or pinch to move, Enter or F snaps, H hides this form, Esc leaves.</div>
</div>
<button class="ph-show">Form</button><div class="ph-flash"></div>`;
};

const CSS = `
body.pc-photo #hud,body.pc-photo #touch,body.pc-photo #pc-replay{visibility:hidden}
#pc-photo{display:none;position:fixed;inset:0;z-index:40;font:12px/1.3 'Courier New',ui-monospace,monospace;color:#14213d;--pv:0}
body.pc-photo #pc-photo{display:block}
#pc-photo .ph-pad{position:absolute;inset:0;cursor:grab;touch-action:none}
#pc-photo .ph-pad:active{cursor:grabbing}
#pc-photo .ph-vig{position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 45%,rgba(0,0,0,calc(var(--pv)*0.75)) 100%)}
#pc-photo .ph-form{position:absolute;right:12px;top:12px;width:304px;max-height:calc(100% - 24px);overflow:auto;background:#f2e8cf;border:2px solid #14213d;box-shadow:4px 4px 0 rgba(20,33,61,.45);padding:8px 10px}
#pc-photo .ph-hd{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid #14213d;margin-bottom:6px;padding-bottom:3px}
#pc-photo .ph-hd b{letter-spacing:.12em}
#pc-photo .ph-hd span{font-size:10px;opacity:.7}
#pc-photo .ph-row{display:grid;grid-template-columns:116px 1fr 56px;align-items:center;gap:6px;margin:4px 0}
#pc-photo .ph-row input[type=range]{width:100%;accent-color:#e4572e}
#pc-photo .ph-row output{text-align:right;font-size:11px}
#pc-photo .ph-row select{grid-column:2/4;font:inherit;background:#fffaf0;border:1px solid #14213d;color:#14213d}
#pc-photo .ph-check input{justify-self:start;accent-color:#e4572e}
#pc-photo .ph-note{font-size:11px;opacity:.75;margin:4px 0}
#pc-photo .ph-btns{display:flex;gap:8px;margin-top:8px}
#pc-photo button{font:inherit;font-weight:bold;letter-spacing:.06em;border:2px solid #14213d;background:#fffaf0;color:#14213d;padding:6px 10px;cursor:pointer}
#pc-photo .ph-save{flex:1;background:#e4572e;color:#f2e8cf}
#pc-photo .ph-ch{margin:2px 0 4px}#pc-photo .ph-c{font-size:11px;padding:1px 0}#pc-photo .ph-c.on{opacity:.55;text-decoration:line-through}#pc-photo .ph-c i{float:right;font-style:normal;opacity:.75}#pc-photo .ph-res{font-size:11px;color:#9a2a10;margin:2px 0 4px}
#pc-photo .ph-album{display:flex;flex-wrap:wrap;gap:3px;margin-top:6px}#pc-photo .ph-album img{width:64px;height:36px;border:1px solid #14213d;object-fit:cover}
#pc-photo .ph-ft{font-size:10px;opacity:.7;margin-top:6px}
#pc-photo .ph-show{display:none;position:absolute;right:12px;top:12px}
#pc-photo.ph-hidden .ph-form{display:none}
#pc-photo.ph-hidden .ph-show{display:block;opacity:.6}
#pc-photo .ph-flash{position:absolute;left:50%;bottom:24px;transform:translateX(-50%);background:#14213d;color:#f2e8cf;padding:6px 12px;opacity:0;pointer-events:none}
#pc-photo .ph-flash.on{animation:phf 2.2s ease-out}
@keyframes phf{0%{opacity:1}70%{opacity:1}100%{opacity:0}}
body.touch #pc-photo .ph-ft{display:none}
@media (max-width:700px),(max-height:500px){#pc-photo .ph-form{width:230px;right:8px;top:8px;max-height:calc(100% - 16px);padding:6px 8px}#pc-photo .ph-row{grid-template-columns:84px 1fr 44px;margin:2px 0}}
`;

export const photoPage: PhotoPage = { html, css: CSS };
