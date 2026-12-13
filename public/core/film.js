// Plan the film from the reader's existing evidence. A frame is always tied to a PDF page.
const titles = {
  opening: 'Opening passage', method: 'The approach', sequence: 'The method',
  comparison: 'Reported change', table: 'Reported values', equation: 'Try the equation',
  finding: 'From the text', recall: 'From the text', image: 'Original page',
};

export function filmPlan({ pages, scenes }) {
  const frames = [];
  for (const scene of scenes) {
    if (!titles[scene.kind] || scene.kind === 'image') continue;
    for (const {page, quote} of scene.steps ?? [scene]) {
      if (!quote || frames.some(f => f.quote === quote && f.page === page && scene.kind === 'sequence')) continue;
      frames.push({page, quote, label: titles[scene.kind], scene});
    }
  }
  const equation = frames.findIndex(f => f.scene.kind === 'equation');
  const reported = frames.some(f => ['table', 'comparison'].includes(f.scene.kind));
  const mode = equation >= 0 ? 'Equation available' : reported ? 'Reported data' :
    frames.length ? 'Guided reading' : 'Page tour';
  if (!frames.length) {
    const count = Math.min(10, pages);
    for (let i = 0; i < count; i++) {
      const page = 1 + Math.round(i * (pages - 1) / Math.max(1, count - 1));
      frames.push({page, quote: '', label: titles.image, scene: {kind: 'image'}});
    }
  }
  return { mode, frames, equation };
}
