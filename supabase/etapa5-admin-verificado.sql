-- ARENA 32 — painel do administrador: selo "verificado" (por enquanto só o selo; ainda sem efeito no jogo).
-- Rode no SQL Editor DEPOIS do schema.sql. NÃO foi executado por mim em um banco real: teste em um projeto de teste primeiro.
-- Segurança: só quem tem o ID 00001 consegue chamar. A checagem é feita AQUI, no banco, com auth.uid(); esconder o painel na página é só aparência.
alter table public.profiles add column if not exists verified boolean not null default false;

create or replace function public.admin_set_verified(p_who text, p_value boolean) returns text
language plpgsql security definer set search_path = public as $$
declare tid uuid; nick text; w text := trim(coalesce(p_who, ''));
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and player_code = '00001') then
    raise exception 'Apenas o administrador (ID 00001) pode fazer isso.';
  end if;
  if length(w) = 0 or length(w) > 32 then raise exception 'Informe o ID ou o apelido do jogador.'; end if;
  select p.id, p.nickname::text into tid, nick from public.profiles p
    where (w ~ '^[0-9]{1,5}$' and p.player_code = lpad(w, 5, '0')) or p.nickname = w::citext limit 1;
  if tid is null then raise exception 'Jogador não encontrado.'; end if;
  update public.profiles set verified = coalesce(p_value, false) where id = tid;
  return nick;
end $$;
revoke all on function public.admin_set_verified(text, boolean) from public, anon;
grant execute on function public.admin_set_verified(text, boolean) to authenticated;

create or replace function public.admin_list_verified() returns table(nickname text, player_code text)
language plpgsql security definer set search_path = public stable as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid() and player_code = '00001') then
    raise exception 'Apenas o administrador (ID 00001) pode fazer isso.';
  end if;
  return query select p.nickname::text, p.player_code from public.profiles p where p.verified order by p.player_number;
end $$;
revoke all on function public.admin_list_verified() from public, anon;
grant execute on function public.admin_list_verified() to authenticated;

-- Quais destes jogadores têm o selo (usado pelo servidor para mostrar o selo em ranking, amigos e salas). Só o servidor (service_role) chama.
create or replace function public.get_verified(p_ids uuid[]) returns table(id uuid)
language sql security definer set search_path = public stable as $$
  select p.id from public.profiles p where p.verified and p.id = any(p_ids);
$$;
revoke all on function public.get_verified(uuid[]) from public, anon, authenticated;
grant execute on function public.get_verified(uuid[]) to service_role;
