'use strict';
// Painel do administrador (selo "verificado"): lógica da página com banco simulado + checagens do SQL.
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const html = fs.readFileSync(__dirname + '/../../site/online.html', 'utf8'), sql = fs.readFileSync(__dirname + '/../../supabase/etapa5-admin-verificado.sql', 'utf8');
const between = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, 'trecho ' + a); return html.slice(i, j); };
const code = between('const VB = ', '// ---- progressão e rankings');
let fails = 0; const t = async (n, f) => { try { await f(); console.log('PASS ' + n); } catch (e) { fails++; console.log('FAIL ' + n + '\n  ' + (e.stack || e).toString().split('\n').slice(0, 3).join('\n  ')); } };
const mk = prof => { const calls = [], toasts = [], els = {}; const ctx = { prof, toast: m => toasts.push(m), esc: s => String(s), $: id => els[id] || (els[id] = { classList: { toggle() { } }, style: {}, innerHTML: '' }),
  sb: { rpc: async (n, a) => { calls.push([n, a]); if (n === 'admin_list_verified') return { data: [{ nickname: 'Ana', player_code: '00012' }] }; return { data: a.p_who } } } }; vm.createContext(ctx); vm.runInContext(code, ctx); return { ctx, calls, toasts, els }; };
(async () => {
  await t('só o ID 00001 vê e usa o painel; convidado e outros IDs não', async () => {
    assert.strictEqual(vm.runInContext('isAdmin({player_code:"00001"})', mk({}).ctx), true); for (const p of [{ player_code: '00002' }, { player_code: '00001', guest: true }, { player_code: '-----' }, null]) assert.strictEqual(vm.runInContext('isAdmin(p)', Object.assign(mk({}).ctx, { p })), false);
    const o = mk({ player_code: '00002', nickname: 'x' }); await vm.runInContext('adminSet("00012", true)', o.ctx); assert.strictEqual(o.calls.length, 0, 'não chega a chamar o banco'); assert.ok(/Apenas o administrador/.test(o.toasts[0]));
  });
  await t('administrador dá e tira o selo (ID ou apelido) e a lista é atualizada', async () => {
    const a = mk({ player_code: '00001', nickname: 'Dono' }); await vm.runInContext('adminSet("00012", true)', a.ctx); await vm.runInContext('adminSet("  Ana ", false)', a.ctx); await vm.runInContext('adminSet("", true)', a.ctx);
    const names = a.calls.map(c => c[0]); assert.strictEqual(names.filter(n => n === 'admin_set_verified').length, 2); assert.strictEqual(JSON.stringify(a.calls[0]), JSON.stringify(['admin_set_verified', { p_who: '00012', p_value: true }])); assert.strictEqual(JSON.stringify(a.calls[2]), JSON.stringify(['admin_set_verified', { p_who: 'Ana', p_value: false }]));
    assert.ok(a.toasts.some(m => /Selo dado a 00012/.test(m)) && a.toasts.some(m => /Selo removido de Ana/.test(m)) && a.toasts.includes('Digite o ID ou o apelido')); assert.ok(/Ana<svg class="vb"[^>]*>.*<\/svg> #00012/.test(a.els.adlist.innerHTML), 'lista de verificados com o selo desenhado: ' + a.els.adlist.innerHTML.slice(0, 120));
  });
  await t('SQL: o banco checa o ID 00001 com auth.uid(); anônimo não executa; ninguém além do servidor altera "verified" direto', async () => {
    assert.strictEqual((sql.match(/player_code = '00001'/g) || []).length, 2, 'as duas funções checam o 00001'); assert.ok(/auth\.uid\(\) is null or not exists/.test(sql));
    assert.ok(/revoke all on function public\.admin_set_verified\(text, boolean\) from public, anon;/.test(sql) && /grant execute on function public\.admin_set_verified\(text, boolean\) to authenticated;/.test(sql) && /security definer set search_path = public/.test(sql));
    assert.ok(!/create policy[^;]*update/i.test(sql), 'nenhuma política de UPDATE criada para o navegador'); assert.ok(/add column if not exists verified boolean not null default false/.test(sql));
  });
  await t('o selo aparece no perfil e o login não depende do SQL do selo (o servidor informa quem tem o selo)', async () => {
    assert.ok(/\(p\.verified \? VB\(18\) : ''\)/.test(html), 'selo no perfil'); assert.ok(!/select\('verified'\)/.test(html), 'sem consulta direta ao banco para o selo (não pode quebrar o login)'); assert.ok(/prof\.verified !== !!m\.verified/.test(html), 'perfil atualiza o selo com a resposta do servidor');
  });
  console.log(fails ? '\n' + fails + ' falhas' : '\n4/4 testes do painel de administrador passaram'); process.exit(fails ? 1 : 0);
})();
