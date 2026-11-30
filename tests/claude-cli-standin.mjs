// A stand-in for the Claude Code program, for tests only. It reads the request on standard input and
// prints one JSON object the way "claude -p --output-format json" does.
//   STANDIN_MODE   structured (default) | text | auth | crash | slow | loggedout (only for "auth status")
//   STANDIN_DRAFT  path of the draft file to answer with
//   STANDIN_LOG    optional path: the arguments and the request are appended there as one JSON line
import fs from 'node:fs';

const mode = process.env.STANDIN_MODE || 'structured';
if (process.argv.includes('--version')) { process.stdout.write('9.9.9 (Claude Code stand-in)\n'); process.exit(0); }
if (process.argv.includes('auth') && process.argv.includes('status')) {
  process.stdout.write(JSON.stringify({ loggedIn: mode !== 'loggedout', authMethod: mode === 'loggedout' ? 'none' : 'claude.ai' }));
  process.exit(0);
}
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (d) => { input += d; });
process.stdin.on('end', () => {
  if (process.env.STANDIN_LOG) fs.appendFileSync(process.env.STANDIN_LOG, JSON.stringify({ args: process.argv.slice(2), input: input.slice(0, 4000), length: input.length }) + '\n');
  if (mode === 'crash') { process.stderr.write('stand-in crashed on purpose\n'); process.exit(3); }
  if (mode === 'auth') {
    process.stdout.write(JSON.stringify({ type: 'result', subtype: 'success', is_error: true, result: 'Failed to authenticate: OAuth session expired and could not be refreshed', num_turns: 1 }));
    return;
  }
  const finish = () => {
    const draft = JSON.parse(fs.readFileSync(process.env.STANDIN_DRAFT, 'utf8'));
    const reply = { type: 'result', subtype: 'success', is_error: false, num_turns: 1, modelUsage: { 'claude-standin': {} }, usage: { input_tokens: input.length, output_tokens: 1 } };
    if (mode === 'text') reply.result = 'Here is the draft:\n```json\n' + JSON.stringify(draft) + '\n```';
    else { reply.result = ''; reply.structured_output = draft; }
    process.stdout.write(JSON.stringify(reply));
  };
  if (mode === 'slow') setTimeout(finish, 60000); else finish();
});
