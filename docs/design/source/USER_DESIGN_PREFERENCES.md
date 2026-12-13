# Preferências de Design do Cláudio

Preferências pessoais e regras de processo — como ele quer que o trabalho de design seja conduzido, documentado e lembrado, distinto das diretrizes técnicas (ver `UI_UX_ENGINEERING_GUIDELINES.md`).

## Regra permanente de captura de conhecimento

> Sempre que o Cláudio enviar um conceito de design, ou o link de um reel/post sobre design, extrair e incorporar habilidades, filosofias, conceitos e teorias reutilizáveis — não apenas descrever o conteúdo — e salvar em memória permanente (resumo curto, automático, sem precisar pedir), além de registrar a pesquisa completa no vault Obsidian (`D:\Obsidian`).

Isso significa, na prática, para qualquer agente que trabalhe com ele:
- Não tratar um link/reel enviado como "aprovado para implementar direto" — primeiro extrair o princípio reutilizável por trás.
- Toda extração vai para dois lugares: memória (resumo) e vault (pesquisa completa, nota em `02-Documentos/Pesquisa - <tema>.md` ou conceito em `01-Ideias/`).
- Nunca esperar ele pedir explicitamente para "salvar" — isso é comportamento padrão.

## Preferências de processo

- **Design-first, sempre**: protótipo em Figma (com motion) antes de qualquer implementação. Evita código direto sem validação visual.
- **Validar tendência antes de adotar**: nenhuma tendência visual (glass, neumorfismo, neobrutalismo, novo padrão de navegação) entra num projeto só porque apareceu em um reel bom — precisa preencher uma lacuna real e não contradizer a identidade visual já em produção.
- **Parcimônia com estilos de impacto**: glassmorphism e tipografia/acentos neon em dark mode são ferramentas de destaque pontual, não um estilo a aplicar amplamente — ele pede explicitamente para restringir a CTAs, métricas críticas e cards de destaque.
- **Acessibilidade não é opcional**: contraste real (não assumido) e nunca comunicar estado só por cor são tratados como requisito, não como nice-to-have.
- **Prefere Insight explicativo em decisões técnicas relevantes**: formato `★ Insight` autorizado para 2-3 pontos quando há uma causa/decisão/aprendizado não óbvio — não em respostas triviais ou entregáveis.

## Projetos de referência conhecidos

- **ProStation**: dashboard de telemetria/monitoramento, tema escuro, onde a maioria dos princípios técnicos abaixo foi aplicada e testada pela primeira vez.
- **Technatomy**: plataforma web de visualização científica 3D (ver `TECHNATOMY_DESIGN_CONTEXT.md` para como esses princípios se transferem).

## O que NÃO fazer

- Não implementar uma tendência visual só por estar em alta.
- Não assumir que uma cor aprovada em um fundo serve para outro sem recalcular contraste.
- Não aplicar glass/neon de forma generalizada "porque fica bonito".
- Não pular o protótipo Figma para ir direto ao código em decisões de design significativas.
