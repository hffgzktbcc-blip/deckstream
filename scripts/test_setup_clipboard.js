const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require('node:path').join(__dirname, '../index.html'), 'utf8');
const start = html.indexOf('function copySetupCommand()');
const end = html.indexOf('\n    // Why a release', start);
assert.ok(start >= 0 && end > start);
const origin = 'http://localhost:3000';
const cmd = 'curl -sSL '+origin+'/daemon/install.sh | bash -s -- '+origin+' deck-main';
async function check(clipboard, expected) {
  const messages = [];
  const context = vm.createContext({navigator:{clipboard},window:{location:{origin}},state:{deviceId:'deck-main'},showToast:msg=>messages.push(msg)});
  vm.runInContext(html.slice(start,end),context);
  await context.copySetupCommand();
  assert.deepEqual(messages,[expected]);
}
(async()=>{
  await check(undefined,'Command: '+cmd);
  await check({},'Command: '+cmd);
  await check({writeText:async()=>{throw new Error('denied')}},'Command: '+cmd);
  await check({writeText:async value=>assert.equal(value,cmd)},'Command copied to clipboard!');
  console.log('Setup clipboard tests passed');
})().catch(err=>{console.error(err);process.exitCode=1});
