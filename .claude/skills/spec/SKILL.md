---
name: spec
description: Escreve a spec testável de um problema em specs/, entrevistando o usuário com a skill grilling. Use no início de cada problema ou mudança relevante de escopo, antes de escrever código.
---

Quem faz a spec é a sessão principal, não um subagente. Não escreva código aqui.

## 1. Levante os fatos
Leia `specs/problema/`, o código existente e o modelo `template.md`, na pasta desta skill. O que der para descobrir lendo, descubra você mesmo; não pergunte e não dispare subagente para isso.

## 2. Entreviste, já
Antes de escrever a spec, chame a skill `grilling` (é o que o `/grill-me` chama) sobre o problema. Não acumule dúvidas para o fim.

**Faça cada rodada com `AskUserQuestion`**, não no formato de texto da `grilling`: até 4 perguntas por chamada, a resposta recomendada como primeira opção. Ver "Dúvidas ao usuário" no CLAUDE.md.

Pergunte o que muda o design ou o escopo: ambiguidade do enunciado, regra de negócio, caso de borda com mais de uma resposta razoável, o que fica de fora. Detalhe pequeno ou reversível vira suposição registrada, não pergunta. Com prazo no enunciado, diga quanto dele sobra e priorize.

Surgiu dúvida enquanto escreve, pergunte na hora.

## 3. Escreva `specs/NNN-nome.md`
Partindo do `template.md`. Mantenha os formatos de `Status:`, `LLM:` e `- [ ] AC-`: o `scripts/gate.mjs` lê esses campos.
- Separe o que o enunciado pede, o que o usuário decidiu e o que você supôs.
- O que ficou sem resposta fica marcado no ponto exato como `[PRECISA ESCLARECER: pergunta e opções]`.
- Cada critério de aceite é verificável (dado, quando, então), observável de fora e tem ID `AC-NNN-n`. Evite "rápido", "fácil", "adequado": diga o número ou o comportamento.
- Cubra os casos de borda (vazio, inválido, duplicado, sem permissão, concorrência, dependência fora do ar); os que entram no escopo viram critério.
- Se o produto chama um modelo, escreva `LLM: sim` e defina as métricas (correção, fidelidade à fonte, segurança, relevância) e os casos difíceis.
- Escopo mínimo que resolve o problema; o resto vai em "Fora de escopo".
- Contrato da API (rotas sob `/api/v1/`, resumo, payloads com limites, erros) para back e front concordarem; ele vira a documentação OpenAPI. Entrada fora do schema responde 422.
- Fatias verticais, da mais essencial para a menos; cada uma funciona e se testa sozinha e lista os critérios que fecha.

## 4. Peça aprovação
Mostre o caminho, o resumo e as suposições. Peça a aprovação com `AskUserQuestion`. `Status: aprovada` só depois do "ok" do usuário e sem nenhuma marca `[PRECISA ESCLARECER]`.
