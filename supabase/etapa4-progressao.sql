-- ARENA 32 — Etapas 4 e 5: progressão OFFLINE e ONLINE independentes + rankings.
-- Rode DEPOIS do schema.sql, no SQL Editor (pode rodar de novo sem problema). NÃO foi executado por mim em um banco real: teste em um projeto de teste primeiro.
-- Regra de segurança: as colunas abaixo SÓ mudam por estas funções, que SÓ o servidor (service_role) pode chamar. O navegador nunca escreve pontos, nível ou rank.

alter table public.profiles add column if not exists off_xp bigint not null default 0;
alter table public.profiles add column if not exists off_points bigint not null default 0;
alter table public.profiles add column if not exists off_matches int not null default 0;
alter table public.profiles add column if not exists on_xp bigint not null default 0;
alter table public.profiles add column if not exists on_points bigint not null default 0;
alter table public.profiles add column if not exists on_matches int not null default 0;
create index if not exists profiles_rank_off on public.profiles (off_points desc, off_xp desc) where off_matches > 0;
create index if not exists profiles_rank_on  on public.profiles (on_points desc, on_xp desc)  where on_matches > 0;

-- Premia UMA partida. p_kind: 'off' (jogo offline, relato validado pelo servidor) ou 'on' (Battle Royale online). X1 e 2X2 NÃO chamam esta função.
create or replace function public.award_progress(p_kind text, p_user uuid, p_pts int, p_xp int, p_place int, p_kills int)
returns table(off_xp bigint, off_points bigint, off_matches int, on_xp bigint, on_points bigint, on_matches int)
language plpgsql security definer set search_path = public as $$
begin
  if p_kind not in ('off','on') then raise exception 'p_kind inválido'; end if;
  if p_pts < 0 or p_pts > 100 or p_xp < 0 or p_xp > 1000 then raise exception 'valores fora do limite'; end if;
  if p_kind = 'off' then
    update public.profiles set off_points = profiles.off_points + p_pts, off_xp = profiles.off_xp + p_xp, off_matches = profiles.off_matches + 1 where id = p_user;
  else
    update public.profiles set on_points = profiles.on_points + p_pts, on_xp = profiles.on_xp + p_xp, on_matches = profiles.on_matches + 1 where id = p_user;
  end if;
  insert into public.matches(user_id, mode, placement, kills, xp, coins, won) values (p_user, case when p_kind = 'off' then 'offline' else 'br' end, p_place, p_kills, p_xp, 0, p_place = 1);
  return query select p.off_xp, p.off_points, p.off_matches, p.on_xp, p.on_points, p.on_matches from public.profiles p where p.id = p_user;
end $$;
revoke all on function public.award_progress(text, uuid, int, int, int, int) from public, anon, authenticated;
grant execute on function public.award_progress(text, uuid, int, int, int, int) to service_role;

create or replace function public.get_progress(p_ids uuid[])
returns table(id uuid, off_xp bigint, off_points bigint, off_matches int, on_xp bigint, on_points bigint, on_matches int)
language sql security definer set search_path = public stable as $$
  select p.id, p.off_xp, p.off_points, p.off_matches, p.on_xp, p.on_points, p.on_matches from public.profiles p where p.id = any(p_ids);
$$;
revoke all on function public.get_progress(uuid[]) from public, anon, authenticated;
grant execute on function public.get_progress(uuid[]) to service_role;

-- Ranking: só quem tem ao menos 1 partida válida na modalidade. Desempate: pontos, XP, número do jogador.
-- Devolve o top p_limit e, se p_me estiver fora dele, a linha do próprio jogador (is_me_extra = true) com a posição real.
create or replace function public.get_ranking(p_kind text, p_limit int, p_me uuid)
returns table(pos bigint, id uuid, nickname text, player_code text, xp bigint, points bigint, matches int, is_me_extra boolean)
language plpgsql security definer set search_path = public stable as $$
begin
  if p_kind not in ('off','on') then raise exception 'p_kind inválido'; end if;
  p_limit := greatest(1, least(coalesce(p_limit, 100), 100));
  if p_kind = 'off' then
    return query with r as (select row_number() over (order by p.off_points desc, p.off_xp desc, p.player_number) as pos, p.id, p.nickname::text as nickname, p.player_code, p.off_xp as xp, p.off_points as points, p.off_matches as matches from public.profiles p where p.off_matches > 0)
      select r.pos, r.id, r.nickname, r.player_code, r.xp, r.points, r.matches, (r.pos > p_limit) from r where r.pos <= p_limit or r.id = p_me order by r.pos;
  else
    return query with r as (select row_number() over (order by p.on_points desc, p.on_xp desc, p.player_number) as pos, p.id, p.nickname::text as nickname, p.player_code, p.on_xp as xp, p.on_points as points, p.on_matches as matches from public.profiles p where p.on_matches > 0)
      select r.pos, r.id, r.nickname, r.player_code, r.xp, r.points, r.matches, (r.pos > p_limit) from r where r.pos <= p_limit or r.id = p_me order by r.pos;
  end if;
end $$;
revoke all on function public.get_ranking(text, int, uuid) from public, anon, authenticated;
grant execute on function public.get_ranking(text, int, uuid) to service_role;

-- O nível/XP antigo (uma coluna só para tudo) deixa de subir por X1/2X2 e pelo salvamento do navegador. Moedas continuam como antes.
create or replace function public.award_match(p_rows jsonb, p_mode text) returns void language plpgsql security definer set search_path = public as $$
declare r jsonb; uid uuid;
begin
  for r in select * from jsonb_array_elements(p_rows) loop
    begin uid := (r->>'id')::uuid; exception when others then continue; end;
    continue when not exists (select 1 from public.profiles where id = uid);
    update public.profiles set coins = coins + (r->>'coins')::int where id = uid;
    -- o histórico do BR online é gravado por award_progress (evita contar duas vezes); duelos gravam aqui
    if p_mode <> 'br' then
      insert into public.matches(user_id, mode, placement, kills, deaths, damage, xp, coins, won)
        values (uid, p_mode, (r->>'place')::int, (r->>'kills')::int, (r->>'deaths')::int, (r->>'dmg')::int, (r->>'xp')::int, (r->>'coins')::int, (r->>'won')::boolean);
    end if;
  end loop;
end $$;
revoke all on function public.award_match(jsonb, text) from public, anon, authenticated;
grant execute on function public.award_match(jsonb, text) to service_role;
