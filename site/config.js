/* Configuração PÚBLICA do site. Nada aqui é segredo.
   NUNCA coloque neste arquivo: service_role key, JWT secret, senhas ou chaves privadas.                      */
window.A32CFG = {
  // Servidor multiplayer já publicado no Render (wss:// = WebSocket seguro)
  WS_URL: "wss://arena32-server.onrender.com/ws",

  // Opcional. Se ficarem VAZIOS, o site busca estes dois valores PÚBLICOS no próprio servidor (rota /config),
  // desde que SUPABASE_URL e SUPABASE_ANON_KEY estejam definidas nas variáveis do Render.
  // Ou cole aqui: Supabase > Project Settings > API > "Project URL" e "anon public" (a chave anon é feita para ficar no site).
  SUPABASE_URL: "",
  SUPABASE_ANON_KEY: ""
};
