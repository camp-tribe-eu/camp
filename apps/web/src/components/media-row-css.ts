// CAMP-443/2 — ОДИН РОЗКЛАД «МЕДІА ЗЛІВА, ТЕКСТ СПРАВА» для карток-посилань.
//
// Картки регіонів (`a.ct-rtile`) і кемпінгів (`a.ct-card__link`) мають різну
// розмітку й тести, що читають їхні класи, тому розкладка живе тут одним
// правилом за ЇХНІМИ класами. Мережа колонок (щільність 1/2/3) не міняється,
// тож картка буває вузькою: медіа зліва лише коли ширина САМОЇ картки
// дозволяє (контейнерний запит), інакше стара вертикальна картка.
// Контейнер — `li` картки (`.ct-rtiles__col`, `.ct-card`): сам елемент
// контейнера запит не стилізує.
// Підключати ОСТАННІМ у `<style>` компонента: однакова специфічність, виграє пізніше.
export const MEDIA_ROW_CSS = `
.ct-rtiles__col,.ct-card{container-type:inline-size}
@container (min-width:22rem){
.ct-rtile,.ct-card__link{flex-direction:row;align-items:stretch;gap:4px}
.ct-rtile__image-wrapper,.ct-card__image{flex:none;align-self:stretch;width:32%;min-height:96px;padding-top:0;margin:0}
.ct-rtile__header,.ct-card__body{flex:1 1 0;min-width:0;height:auto}
}
`;
