// CAMP-443/2 — ОДИН РОЗКЛАД «МЕДІА ЗЛІВА, ТЕКСТ СПРАВА» для карток-посилань.
//
// Картки регіонів (`a.ct-rtile`) і кемпінгів (`a.ct-card__link`) мають різну
// розмітку й тести, що читають їхні класи, тому розкладка живе тут одним
// правилом за ЇХНІМИ класами, а не новим класом на кожному вузлі.
// Кнопка-картка `media-card.tsx` має ту саму схему: медіа 56–128px, далі текст.
// Підключати ОСТАННІМ у `<style>` компонента: однакова специфічність, виграє пізніше.
export const MEDIA_ROW_CSS = `
.ct-rtile,.ct-card__link{flex-direction:row;align-items:stretch;gap:4px}
.ct-rtile__image-wrapper,.ct-card__image{flex:none;align-self:stretch;width:36%;max-width:128px;min-height:96px;padding-top:0;margin:0}
.ct-rtile__header,.ct-card__body{flex:1 1 0;min-width:0;height:auto}
`;
