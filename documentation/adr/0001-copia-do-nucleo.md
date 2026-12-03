# ADR 0001 — Cópia do núcleo

Estado: aceito. Preservar uma cópia literal do núcleo original, identificada por commit e hashes, e adaptar o acesso nas fachadas do Studio. Isso reduz o risco de mudar cálculos; novas dependências exigem atualizar a cópia e o manifesto a partir da origem. `migration/verificar_nucleo.py` verifica integridade.
