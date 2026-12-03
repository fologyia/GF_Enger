/** Configurações da estação e procedência do motor de cálculo. */
import { Botao, Linha } from "@/components/ui"
import { usePrancheta } from "@/modules/formula-studio/contexto"
import { useMotor } from "@/services/consultas"
import { useEstacao } from "@/stores/workspace"

export function CentroDeConfiguracoes() {
  const { tema, definirTema, alternarPainel } = useEstacao()
  const { densidade, definirDensidade } = usePrancheta()
  const { data: motor } = useMotor()
  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto max-w-2xl space-y-5">
        <section className="rounded-md border border-line bg-panel p-4">
          <h2 className="mb-3 text-[13px] font-semibold">Aparência</h2>
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-40 text-[12px] text-muted">Tema</span>
            <Botao variante={tema === "dark" ? "primario" : "normal"} onClick={() => definirTema("dark")}>
              Escuro
            </Botao>
            <Botao variante={tema === "light" ? "primario" : "normal"} onClick={() => definirTema("light")}>
              Claro
            </Botao>
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="w-40 text-[12px] text-muted">Detalhe dos blocos</span>
            {(["compacto", "normal", "expandido"] as const).map((d) => (
              <Botao key={d} variante={densidade === d ? "primario" : "normal"} onClick={() => definirDensidade(d)}>
                {d}
              </Botao>
            ))}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span className="w-40 text-[12px] text-muted">Painéis</span>
            <Botao
              onClick={() => {
                alternarPainel("explorador", true)
                alternarPainel("inspetor", true)
                alternarPainel("inferior", true)
              }}
            >
              Mostrar todos
            </Botao>
          </div>
        </section>
        <section className="rounded-md border border-line bg-panel p-4">
          <h2 className="mb-2 text-[13px] font-semibold">Motor de cálculo</h2>
          <p className="mb-2 text-[12px] leading-relaxed text-muted">
            Os cálculos vêm do núcleo do GBEnger, copiado sem alteração. Toda resposta registra de qual cópia veio.
          </p>
          {motor ? (
            <>
              <Linha rotulo="Origem" valor={motor.repositorio} />
              <Linha rotulo="Commit do núcleo" valor={motor.commit_nucleo} />
              <Linha rotulo="Manifesto (sha256)" valor={`${motor.sha_manifesto.slice(0, 24)}…`} />
              <Linha rotulo="Versão do Studio" valor={motor.versao_app} />
            </>
          ) : (
            <p className="text-[12px] text-muted">A API não respondeu.</p>
          )}
        </section>
      </div>
    </div>
  )
}
