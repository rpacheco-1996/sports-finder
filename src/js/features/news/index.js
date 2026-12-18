/**
 * News Feed feature — reserved for you to build!
 *
 * This function is called once at startup from src/js/main.js.
 * See README.md in this folder for step-by-step instructions.
 *
 * @param {object} context
 * @param {HTMLElement | null} context.container - The <section id="news-feed"> element in src/index.html (starts hidden).
 * @param {() => object} context.getState - Returns the current app state (sport, team, place, market, ...).
 * @param {(listener: (state: object) => void) => () => void} context.subscribe - Runs your callback whenever the sport, team, location, or slate changes.
 */
export function initNews({ container, getState, subscribe }) {
  if (!container) return;

  // Example starting point:
  //
  // async function renderNews(state) {
  //   container.hidden = false;
  //   container.innerHTML = `<h2>${state.sport.toUpperCase()} News</h2>`;
  // }
  //
  // subscribe(renderNews);
  // renderNews(getState());
  void getState;
  void subscribe;
}
