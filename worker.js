importScripts('engine.js');
onmessage = ({ data }) => {
  const g = new Chess.Game();
  for (const m of data.moves) g.make(m);
  postMessage({ id: data.id, move: data.hint ? Chess.hint(g) : Chess.choose(g, data.level) });
};
