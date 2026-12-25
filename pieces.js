/* Original piece artwork. Shapes are shared; the kit colours come from CSS (.spurs / .arsenal). */
const ART = (() => {
  const base = '<path class="k" d="M22 91h56v-7q0-6-7-6H29q-7 0-7 6z"/>';
  const shapes = {
    1: '<path class="k" d="M42 48h16q1 17 13 30H29q12-13 13-30z"/><circle class="k" cx="50" cy="35" r="14"/><path class="t" d="M38 52h24"/>',
    4: '<path class="k" d="M27 20h12v8h6v-8h10v8h6v-8h12v21l-9 8v21l7 8H29l7-8V49l-9-8z"/><path class="t" d="M36 50h28M36 69h28"/>',
    3: '<path class="k" d="M42 62h16q2 9 11 16H31q9-7 11-16z"/><path class="k" d="M50 19c15 10 20 22 15 33q-3 7-7 10H42q-4-3-7-10c-5-11 0-23 15-33z"/><circle class="k" cx="50" cy="14" r="6"/><path class="t" d="M50 32v18M42 40h16"/>',
    5: '<path class="k" d="M20 30l14 21 3-28 13 25 13-25 3 28 14-21-9 38q-1 5 1 10H28q2-5 1-10z"/><g class="k"><circle cx="19" cy="27" r="6"/><circle cx="37" cy="19" r="6"/><circle cx="63" cy="19" r="6"/><circle cx="81" cy="27" r="6"/></g><path class="t" d="M30 66q20-6 40 0"/>',
    6: '<path class="k" d="M45 6h10v8h9v10h-9v10H45V24h-9V14h9z"/><path class="k" d="M50 41c5-12 29-12 31 5 1 13-11 18-13 32H32C30 64 18 59 19 46c2-17 26-17 31-5z"/><path class="t" d="M50 41v24M33 66q17-5 34 0"/>',
    horse: '<path class="k" d="M33 78c0-17 15-21 15-33-6 1-10 9-18 9-7 0-11-6-8-12 5-9 13-12 16-21l-2-11 12 7c22-1 34 17 34 38 0 9-2 16-1 23z"/><circle class="d" cx="43" cy="31" r="3.4"/><path class="t" d="M58 25q13 10 12 34"/>',
    cockerel: '<path class="c" d="M36 24q-5-12 5-11 2-10 11-5 9-4 11 6 9 2 4 13z"/><path class="c" d="M34 44q-7 12 2 15 8-2 6-14z"/><path class="b" d="M37 27L16 38l21 8z"/><path class="k" d="M37 26c10-10 29-6 32 12 2 15 4 27 8 40H29c0-12 11-18 10-30-4-3-6-7-6-12 0-4 1-7 4-10z"/><circle class="d" cx="47" cy="32" r="3.6"/><path class="t" d="M45 64q8 5 14-1M54 52q7 4 12-2"/>',
    cannon: '<path class="k" d="M12 28l9-15 7 3 46 23q11 7 6 17-6 9-17 5L18 36z"/><path class="t" d="M30 18l-8 19M61 33l-8 18"/><circle class="k" cx="52" cy="61" r="18"/><path class="t" d="M52 46v30M37 61h30"/><circle class="d" cx="52" cy="61" r="4"/>'
  };
  return (type, team, classic) => {
    const s = type === 2 ? (team === 'spurs' && !classic ? 'cockerel' : 'horse')
      : type === 4 && team === 'arsenal' && !classic ? 'cannon' : type;
    return `<svg class="pc ${team}" viewBox="0 0 100 100" aria-hidden="true">${shapes[s]}${base}</svg>`;
  };
})();
