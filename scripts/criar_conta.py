"""Cria uma conta ou troca sua senha por terminal usando os dados do Studio."""

from __future__ import annotations

import argparse
import getpass
import os
import sys
from pathlib import Path

from pydantic import ValidationError
from sqlalchemy.orm import Session


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dados", type=Path, required=True)
    parser.add_argument("--email", required=True)
    parser.add_argument("--papel", choices=("admin", "usuario"), default="admin")
    parser.add_argument("--trocar-senha", action="store_true", help="Trocar a senha de uma conta existente.")
    parser.add_argument("--postgresql", action="store_true", help="Usar GBENGER_DATABASE_URL como no serviço.")
    args = parser.parse_args()
    if args.postgresql:
        if not os.environ.get("GBENGER_DATABASE_URL", "").startswith("postgresql+psycopg://"):
            parser.error("Configure GBENGER_DATABASE_URL com postgresql+psycopg:// antes de iniciar.")
    else:
        os.environ["GBENGER_DATABASE_URL"] = ""
    if not sys.stdin.isatty():
        parser.error("Execute em um terminal interativo para informar a senha sem eco.")
    atual = getpass.getpass("Senha atual: ") if args.trocar_senha else None
    senha = getpass.getpass("Nova senha: " if args.trocar_senha else "Senha da nova conta: ")
    if senha != getpass.getpass("Repita a senha: "):
        parser.error("As senhas não coincidem.")
    os.environ["GBENGER_DATA_DIR"] = str(args.dados.resolve())
    sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "backend"))
    from app.erros import FalhaDaApi
    from app.modules import contas
    from app.repositories import banco
    from app.schemas.contas import ContaNova

    try:
        contas.validar_tamanho_da_senha(senha)
        dados = ContaNova.model_validate({"email": args.email, "senha": senha, "papel": args.papel})
        engine = banco.motor()
        banco.exigir_esquema_atual(engine)
        banco.criar_tabelas()
        with Session(banco.motor(), expire_on_commit=False) as sessao:
            if atual is None:
                conta = contas.criar_conta(sessao, dados.email, dados.senha.get_secret_value(), dados.papel)
            else:
                conta = contas.trocar_senha(sessao, dados.email, atual, dados.senha.get_secret_value())
    except ValidationError:
        parser.error("Informe um e-mail válido.")
    except FalhaDaApi as erro:
        parser.error(str(erro.detail))
    except RuntimeError as erro:
        parser.error(str(erro))
    if args.trocar_senha:
        print("Senha alterada. Entre novamente com a nova senha.")
    else:
        print(f"Conta criada: {conta.email} ({conta.papel}).")


if __name__ == "__main__":
    main()
