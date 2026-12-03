# Riscos e controles

- Divergência de cálculo: preservar núcleo e comparar com fixtures do original; ampliar cobertura antes de declarar novas capacidades migradas.
- Alteração acidental do núcleo ou dados: verificar hashes com `python migration/verificar_nucleo.py`.
- Cache e estado do servidor: investigar defeitos registrados antes de suportar edição de catálogos em execução.
- Ponte de editores legados: validar eventos, versões e coordenadas com referências do original.
- Persistência concorrente: respeitar controle de versão dos documentos e testar conflitos.
- Cobertura visual e de navegador: testes atuais de API e unidade não substituem E2E.
- Engenharia: as referências preservam comportamento, não certificam conformidade normativa nem corrigem defeitos conhecidos.
