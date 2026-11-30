// Mounted only by the browser acceptance runner. This second paper uses the shipped controls as a new adapter would.
export async function mountTrafficRound() {
  const { h, downloadText } = await import('/ui/dom.js');
  const { scenarioChoices, scenarioByline } = await import('/ui/scenario-round.js');
  const { braessTemplate } = await import('/core/templates.js');
  const { execute, finalizeSpec } = await import('/core/model.js');
  const { makeRootVersion } = await import('/core/records.js');
  const { commitSealed } = await import('/store.js');
  const { publishScenarioChallenge, exportVersion } = await import('/services.js');
  const { spec } = finalizeSpec(braessTemplate());
  const parent = await makeRootVersion({ spec, name: 'Traffic author', now: '2026-11-20T00:00:00Z' });
  await commitSealed([parent]);
  const view = document.querySelector('main');
  view.replaceChildren(scenarioChoices({ question: 'How many commuters use the road?', commitLabel: 'Run this morning',
    options: [2000, 4000].map(value => ({ key: 'cars-' + value, label: value + ' cars', value })),
    onConfirm: ({ value }) => {
      const inputs = { N: value };
      const minutes = execute(spec, inputs).outputs.T_new;
      view.replaceChildren(h('p', { 'data-testid': 'traffic-result' }, minutes + ' minutes'), scenarioByline({
        statement: `With ${value} cars and the shortcut open, the trip takes ${minutes} minutes.`,
        onPublish: async byline => {
          const child = await publishScenarioChallenge({ parent, spec, inputs, ...byline });
          const file = await exportVersion(child.id);
          downloadText(file.fileName, file.text);
        },
      }));
    },
  }));
}
