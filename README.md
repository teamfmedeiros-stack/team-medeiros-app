# Team Medeiros — app externo da consultoria

App web completo da consultoria: gestão do coach (alunos, métricas, obrigações,
dietas, treinos, financeiro, vencimentos, alimentos, exercícios, ajustes,
check-ins com feedback e ranking) e área do aluno com login/senha próprios
(treino com vídeo e séries de aquecimento/preparo/trabalho com intervalo e
carga por fase, anotação de carga/reps, volume load com gráfico evolutivo,
dieta, check-in estruturado com fotos de avaliação (frente, lado e costas),
feedbacks e ranking com estrelinhas).

Layout escuro, logo Team Medeiros e botões brancos. Bancos já populados e
pesquisáveis: alimentos com valores por 100g da Tabela TACO (NEPA/UNICAMP,
4ª ed., 2011 — confira/edite no app se precisar) e exercícios de todos os
grupamentos, além de cadastrar itens próprios.

## Técnica (pensado para custar o mínimo no Railway)

- **Um único serviço Node** (sem dependências externas), escutando em
  `process.env.PORT`.
- Banco **SQLite** embutido (Node 24), em caminho configurável por
  `DATABASE_PATH` — no Railway, aponte para o **volume persistente**
  (ex.: `/data/team-medeiros.db`) para os dados não sumirem a cada deploy.
- **Fotos de check-in** (frente/lado/costas) como arquivos em `UPLOAD_DIR`
  (Railway: `/data/uploads`, mesmo volume), JPG/PNG/WebP/HEIC até 5 MB cada
  (`PHOTO_MAX_MB` ajusta). Sem link público: só o próprio aluno e o coach
  acessam, pela sessão. Fotos de check-ins antigos ficam na ficha/fila para
  comparação.
- Senhas com **hash scrypt + salt**, sessões no servidor com cookie
  `HttpOnly`/`SameSite=Lax` (e `Secure` em HTTPS). Nenhum segredo no código.

## Rodar local

Requer Node 22+ (recomendado 24).

```bash
cd team-medeiros-externo
node server.js
# abra http://localhost:3000
```

Na primeira abertura, o app pede a criação do usuário do coach. Depois,
cadastre os alunos (aba Alunos) com login e senha próprios para cada um.
O banco local fica em `data/team-medeiros.db` (apague a pasta `data/` para
começar do zero).

## Publicar no Railway (conta do Felipe)

1. Crie a conta no Railway **em seu nome** e assine o plano **Hobby**
   (o pagamento é cadastrado por você, direto no provedor — nunca
   compartilhe senha ou cartão em chat).
2. Suba este projeto para um repositório seu no GitHub (ou use
   `railway up` com a CLI do Railway a partir desta pasta).
3. No Railway: **New Project → Deploy from GitHub repo** (ou CLI) e
   selecione este projeto. O `Dockerfile`/`railway.json` já estão prontos.
4. No serviço, adicione um **Volume** com mount path `/data`.
5. Em **Variables**, defina:
   - `DATABASE_PATH=/data/team-medeiros.db`
   - `UPLOAD_DIR=/data/uploads`
   - `NODE_ENV=production`
   - (Opcional) `COACH_NAME`, `COACH_USERNAME`, `COACH_PASSWORD` para criar
     o coach no primeiro boot. Sem isso, o app pede a criação na primeira
     abertura do link — faça isso você mesmo, antes de divulgar o link.
   - Não defina `PORT`: o Railway define automaticamente.
6. Em **Settings → Networking**, gere o domínio de teste do Railway
   (algo como `seu-app.up.railway.app`) ou conecte um domínio próprio.
7. Abra o **link de teste**, crie o coach, cadastre um aluno de teste e
   confira login do aluno, treino, dieta e check-in **antes** de liberar
   para os alunos reais. Depois apague o aluno de teste.
8. Ajustes finos de telas e regras podem ser feitos já hospedado, com
   novos deploys — os dados ficam no volume.

## Análise assistida por IA (opcional, desligada por padrão)

O check-in do coach tem uma área **“Análise assistida”**, mas ela **não vem
conectada**: sem `AI_PROVIDER` e `AI_API_KEY` nas variáveis do Railway,
nenhuma foto ou resposta sai do app e o botão só explica o que falta.
Configurar as variáveis sozinho também não liga a análise nesta versão —
ativar exige escolher um provedor e concluir a integração dele.

Quando for ativada, as regras são: a IA é **só apoio ao coach** (resumir
respostas, apontar mudanças visíveis entre fotos e pontos para revisão),
**nunca diagnóstico médico**, e a **revisão e decisão final são do coach**.
O aluno autoriza o envio das fotos no próprio check-in (caixa opcional,
desmarcada por padrão); sem esse consentimento, nada é enviado.

**Custo e privacidade (LGPD):** provedores de IA cobram por uso (por
análise/foto), então cada análise futura tem custo variável além da
hospedagem — confira a tabela do provedor antes de ativar. Fotos de
avaliação são dados pessoais sensíveis na prática: trate com consentimento,
acesso mínimo, retenção definida e exclusão quando o aluno pedir ou sair
da consultoria (excluir o aluno no app apaga também os arquivos das fotos).

## Limitações conhecidas

- Sem recuperação de senha por e-mail: o coach redefine a senha do aluno
  na ficha dele.
- Vídeos de exercício são links externos (ex.: YouTube), editáveis no banco
  de exercícios e no treino.
- SQLite atende bem uma consultoria; se um dia crescer muito, migrar para
  Postgres é o passo seguinte.
- Faça backup periódico do arquivo do banco **e da pasta de fotos**
  (`UPLOAD_DIR`) no volume (download pelo Railway/CLI) — juntos eles
  guardam alunos, treinos, dietas, financeiro e fotos de check-in.
