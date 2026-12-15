// Gerado a partir das seções das páginas originais (não editar à mão sem conferir com o original).
/** Os grupos do inspetor de cada ferramenta e modo: [chave do título, campos]. */
export const GRUPOS_DAS_LIGACOES: Record<string, Record<string, [string, string[]][]>> = {
  ligacoes_estruturais: {
    chapa_simples: [
      ["steel.sec.beamSupport", ["norma", "perfil", "aco_viga", "apoio", "t_apoio_mm", "recorte", "recorte_altura_mm", "recorte_comprimento_mm"]],
      ["steel.sec.bolts", ["parafuso", "grau", "rosca_no_plano", "furo_com_broca", "n_parafusos", "passo_mm", "borda_vertical_mm", "borda_alma_mm", "topo_alma_mm", "distancia_solda_furo_mm", "borda_horizontal_chapa_mm"]],
      ["steel.sec.plateWeld", ["t_chapa_mm", "aco_chapa", "perna_solda_mm", "eletrodo"]],
      ["steel.sec.designForces", ["v_sd_kN", "n_sd_kN", "anglo"]],
    ],
    cantoneira_dupla: [
      ["steel.sec.beamSupport", ["norma", "perfil", "aco_viga", "apoio", "t_apoio_mm", "aco_apoio", "recorte", "recorte_altura_mm", "recorte_comprimento_mm"]],
      ["steel.sec.anglesBolts", ["cantoneira", "aco_cantoneira", "comprimento_mm", "parafuso", "grau", "rosca_no_plano", "furo_com_broca", "n_parafusos", "passo_mm", "borda_vertical_mm", "gabarito_alma_mm", "gabarito_apoio_mm", "borda_alma_mm", "topo_alma_mm"]],
      ["steel.sec.designForces", ["v_sd_kN", "anglo"]],
    ],
    barra_parafusada: [
      ["steel.sec.memberGusset", ["norma", "peca", "cantoneira", "largura_mm", "t_peca_mm", "aco_peca", "duas_pecas", "t_no_mm", "aco_no", "largura_no_mm"]],
      ["steel.sec.bolts", ["parafuso", "grau", "rosca_no_plano", "furo_de_broca", "n_parafusos", "passo_mm", "borda_barra_mm", "borda_no_mm", "gabarito_mm"]],
      ["steel.sec.designForces", ["n_t_sd_kN", "n_c_sd_kN", "k_no", "l_livre_no_mm", "minimo_45kN", "theta_graus"]],
    ],
    chapa_cabeca: [
      ["steel.sec.beamSupport", ["norma", "perfil", "aco_viga", "apoio", "t_apoio_mm", "aco_apoio"]],
      ["steel.sec.plateWeld", ["cobertura", "tamanho", "t_chapa_mm", "aco_chapa", "extensao_mm", "sobra_lateral_mm", "perna_solda_mm", "perna_mesa_mm", "eletrodo"]],
      ["steel.sec.bolts", ["parafuso", "grau", "rosca_no_plano", "furo_com_broca", "n_por_linha", "passo_mm", "borda_vertical_mm", "gabarito_mm", "borda_horizontal_mm", "arranjo_u", "distancia_alma_mm"]],
      ["steel.sec.designForces", ["v_sd_kN"]],
    ],
    perfil_frio: [
      ["steel.sec.sectionPlate", ["perfil", "t_perfil_mm", "area_perfil_mm2", "excentricidade_mm", "aco_perfil", "t_chapa_mm", "aco_chapa"]],
      ["steel.sec.bolts", ["parafuso", "especificacao", "rosca_no_plano", "planos_de_corte", "n_linhas", "n_por_linha", "passo_mm", "gabarito_mm", "borda_mm", "borda_lateral_mm"]],
      ["steel.sec.designForces", ["n_sd_kN", "v_sd_kN", "barra_axial", "n_rd_barra_kN"]],
    ],
    solda: [
      ["steel.sec.welds", ["norma", "combinacao", "metodo", "arranjo", "comprimento_mm", "largura_mm", "perna_mm", "eletrodo", "t1_mm", "t2_mm", "aco"]],
      ["steel.sec.designForces", ["v_sd_kN", "n_sd_kN", "m_sd_kNm"]],
    ],
    barra_soldada: [
      ["steel.sec.memberGusset", ["norma", "combinacao", "modo", "peca", "cantoneira", "largura_mm", "t_peca_mm", "aco_peca", "duas_pecas", "t_no_mm", "aco_no", "largura_no_mm"]],
      ["steel.sec.memberWelds", ["eletrodo", "perna_mm", "distribuicao", "solda_na_ponta", "l_dorso_mm", "l_borda_mm", "cobrimento_mm", "passo_arredondamento_mm"]],
      ["steel.sec.designForces", ["n_t_sd_kN", "n_c_sd_kN", "k_no", "l_livre_no_mm", "minimo_45kN", "anglo"]],
      ["steel.sec.gussetSupport", ["com_apoio", "theta_graus", "l_apoio_mm", "perna_apoio_mm", "excentricidade_mm", "apoio", "t_apoio_mm", "aco_apoio", "perfil_apoio", "orientacao", "perto_da_extremidade"]],
    ],
    chapa_apoio: [
      ["steel.sec.weld", ["norma", "combinacao", "modo", "tipo_solda", "lados", "t_chapa_mm", "aco_chapa", "comprimento_mm", "perna_mm", "profundidade_mm", "descontar_3mm", "eletrodo", "intermitente", "segmento_mm", "n_segmentos", "passo_arredondamento_mm"]],
      ["steel.sec.designForces", ["n_sd_kN", "v_sd_kN", "m_sd_kNm", "minimo_45kN"]],
      ["steel.sec.support", ["apoio", "t_apoio_mm", "aco_apoio", "perfil_apoio", "orientacao", "perto_da_extremidade"]],
    ],
    contorno: [
      ["steel.sec.sectionPlate", ["norma", "combinacao", "forma", "perfil", "aco_perfil", "t_chapa_mm", "aco_chapa", "eletrodo", "perna_mm"]],
      ["steel.sec.designForces", ["n_sd_kN", "vx_sd_kN", "vy_sd_kN", "mx_sd_kNm", "my_sd_kNm", "t_sd_kNm", "contato"]],
    ],
  },
  projeto_parafusos: {
    mecanico: [
      ["steel.sec.standardBolt", ["rosca", "classe", "numero_parafusos", "diametro_circulo_mm", "coordenadas_mm"]],
      ["steel.sec.preload", ["fracao_pre_carga_prova", "fator_porcar_K", "incerteza_pre_carga", "perda_pre_carga", "constante_rigidez_C"]],
      ["steel.sec.serviceLoads", ["carga_axial_kN", "carga_cortante_kN", "momento_tombamento_Nm", "torque_grupo_Nm", "rosca_no_plano_corte"]],
      ["steel.sec.frictionPlate", ["coeficiente_atrito_junta", "numero_interfaces_atrito", "espessura_chapa_mm", "diametro_furo_mm", "distancia_centro_borda_mm", "limite_esmagamento_MPa", "escoamento_chapa_MPa", "fator_minimo"]],
      ["steel.sec.fatigue", ["fadiga_axial", "carga_axial_min_kN", "carga_axial_max_kN", "momento_min_Nm", "momento_max_Nm", "fator_concentracao_fadiga_Kf", "limite_fadiga_parafuso_MPa"]],
    ],
    estrutural: [
      ["steel.sec.standardBolts", ["norma", "designacao", "grau", "d_h_mm", "tipo_furo", "furo_com_broca", "rosca_no_plano", "n_planos", "deformacao_limitada"]],
      ["steel.sec.partsGeometry", ["t", "aco", "f_y", "f_u", "pega", "n_lin", "n_col", "s", "g", "e", "e_v", "coordenadas"]],
      ["steel.sec.groupForces", ["N", "V", "M", "excentricidade_mm", "gama_f", "valores_sao_de_calculo", "N_t", "M_t", "interacao_por_tabela", "metodo_grupo"]],
      ["steel.sec.frictionScope", ["ligacao_por_atrito", "superficie", "C_e", "patinavel_sem_pintura", "K_torque", "ligacao_principal", "fora_do_escopo"]],
      ["steel.sec.tensionMember", ["A_g", "e_c", "chapa_largura", "chapa_t", "chapa_furos"]],
      ["steel.sec.anglo", ["revestimento", "peca_por_esbeltez"]],
      ["steel.sec.prying", ["alavanca", "alav_a", "alav_b", "alav_p", "alav_d_f", "alav_t", "alav_plastico", "F_t_com_alavanca"]],
    ],
  },
  emenda_pilar: {
    verificar: [
      ["steel.sec.sectionsMaterials", ["perfil_superior", "perfil_inferior", "aco_perfis", "aco_talas", "E", "gama_a1", "gama_a2"]],
      ["steel.sec.bolts", ["diametro", "grau", "rosca_no_plano", "verificar_deslizamento", "superficie", "fator_servico"]],
      ["steel.sec.spliceType", ["contato", "gap"]],
      ["steel.sec.column", ["Lx", "Kx", "Ly", "Ky", "a", "vao_b", "Nc_Rd_informado", "criterio_minimo", "distribuicao"]],
      ["steel.sec.spliceForces", ["casos"]],
      ["steel.sec.flangePlates", ["bp", "tp", "nl", "nr", "g", "s", "ep", "ec", "x1_u", "raio_u"]],
      ["steel.sec.innerPlates", ["talas_internas", "bi", "ti"]],
      ["steel.sec.webPlates", ["bw", "twp", "nc", "m", "sh", "sv", "ewv", "ewc"]],
    ],
  },
  ligacao_rigida: {
    verificar: [
      ["steel.sec.beamColumnSteels", ["viga", "pilar", "aco_viga", "aco_pilar", "aco_chapa", "gama_a1", "gama_a2"]],
      ["steel.sec.designForces", ["M", "V", "N_pilar", "V_pilar", "outro_lado", "M2", "topo_do_pilar"]],
      ["steel.sec.boltsEndPlate", ["diametro", "grau", "rosca_no_plano", "bp", "tp", "g", "pfo", "pfi", "de", "simetrica", "parafusos_comprimidos"]],
      ["steel.sec.beamWelds", ["solda_mesa", "perna_mesa", "perna_alma", "eletrodo"]],
      ["steel.sec.columnReinforcement", ["enrijecedores", "ts", "bs", "corte", "reforco_alma"]],
    ],
    enrijecida: [
      ["steel.sec.connection4E", ["ligacao"]],
      ["steel.sec.stiffener", ["aco_enrijecedor", "espessura_enrijecedor_mm", "comprimento_enrijecedor_mm", "borda_mesa_pilar_mm"]],
    ],
  },
  nos_tubulares: {
    verificar: [
      ["steel.sec.jointSteels", ["forma", "tipo", "aco_banzo", "aco_diagonais", "gama"]],
      ["steel.sec.chord", ["banzo", "N0", "M0"]],
      ["steel.sec.braces", ["diagonal1", "diagonal2", "theta1", "theta2", "N1", "N2", "g"]],
    ],
  },
  ligacao_contraventamento: {
    verificar: [
      ["steel.sec.bracingMethod", ["metodo", "P_tracao_kN", "P_compressao_kN", "theta_graus", "criterio_anglo"]],
      ["steel.sec.beamColumn", ["perfil_viga", "perfil_coluna", "ligacao_na_mesa_da_coluna"]],
      ["steel.sec.ufm", ["caso", "ajuste", "reacao_viga_kN", "transferencia_kN", "x_mm", "y_mm", "anular_Vb", "delta_Vb_kN"]],
      ["steel.sec.gusset", ["t_chapa_mm", "Fy_chapa_MPa", "Fu_chapa_MPa", "t_chapa_de_topo_mm", "lh_mm", "corte_h_mm", "lv_mm", "corte_v_mm"]],
      ["steel.sec.braceBolts", ["designacao_do_parafuso", "grau_do_parafuso", "planos_de_corte", "rosca_no_plano", "fileiras", "por_fileira", "passo_mm", "gabarito_mm", "extremidade_mm", "t_barra_mm", "Fu_barra_MPa", "extremidade_barra_mm"]],
      ["steel.sec.whitmore", ["comprimento_de_flambagem_mm", "K_flambagem", "trecho_whitmore_na_alma_mm"]],
      ["steel.sec.gussetWelds", ["FEXX_MPa", "perna_na_viga_mm", "perna_na_coluna_mm", "fator_de_ductilidade"]],
      ["steel.sec.distortion", ["considerar_distorcao", "area_do_contraventamento_mm2", "b_viga_mm", "c_coluna_mm"]],
    ],
    dimensionar: [
      ["steel.sec.bracingMethod", ["metodo", "P_tracao_kN", "P_compressao_kN", "theta_graus", "criterio_anglo"]],
      ["steel.sec.beamColumn", ["perfil_viga", "perfil_coluna", "ligacao_na_mesa_da_coluna"]],
      ["steel.sec.ufm", ["caso", "ajuste", "reacao_viga_kN", "transferencia_kN", "x_mm", "y_mm", "anular_Vb", "delta_Vb_kN"]],
      ["steel.sec.gusset", ["t_chapa_mm", "Fy_chapa_MPa", "Fu_chapa_MPa", "t_chapa_de_topo_mm", "lh_mm", "corte_h_mm", "lv_mm", "corte_v_mm"]],
      ["steel.sec.braceBolts", ["designacao_do_parafuso", "grau_do_parafuso", "planos_de_corte", "rosca_no_plano", "fileiras", "por_fileira", "passo_mm", "gabarito_mm", "extremidade_mm", "t_barra_mm", "Fu_barra_MPa", "extremidade_barra_mm"]],
      ["steel.sec.whitmore", ["comprimento_de_flambagem_mm", "K_flambagem", "trecho_whitmore_na_alma_mm"]],
      ["steel.sec.gussetWelds", ["FEXX_MPa", "perna_na_viga_mm", "perna_na_coluna_mm", "fator_de_ductilidade"]],
      ["steel.sec.distortion", ["considerar_distorcao", "area_do_contraventamento_mm2", "b_viga_mm", "c_coluna_mm"]],
    ],
  },
  placa_de_base: {
    verificar: [
      ["steel.sec.columnAnchors", ["perfil", "tipo", "n_chumbadores", "chumbador", "a1_mm", "a2_mm", "a1_x_mm", "d_b_mm", "passo_mm", "d_f_mm"]],
      ["steel.sec.anchorType", ["aco_chumbador", "ancoragem", "e_h_mm", "chapa_na_ponta_mm", "chapa_ponta_esp_mm", "verificar_concreto", "h_ef_mm", "n_rd_fabricante_kN", "por_formula"]],
      ["steel.sec.plate", ["t_placa_mm", "aco_placa", "e_n_mm", "lx_mm", "ly_mm", "a_mm"]],
      ["steel.sec.concreteBlock", ["fck_MPa", "razao_a2_a1", "bloco_x_mm", "bloco_y_mm", "bloco_z_mm", "modo_bloco", "desloc_x_mm", "desloc_y_mm", "graute_rd_MPa"]],
      ["steel.sec.ulsForces", ["combinacao", "n_sd_kN", "m_sd_kNm", "m_sd_y_kNm", "v_sd_kN", "casos"]],
      ["steel.sec.shear", ["cortante", "mu", "b_v_mm", "b_h_mm", "t_pv_mm", "t_arruela_mm", "cisalhamento_penetracao_total"]],
      ["steel.sec.shearTorsion", ["distribuicao", "vx_kN", "vy_kN", "mz_kNm"]],
      ["steel.sec.baseWelds", ["aco_pilar", "eletrodo", "perna_pilar_mm", "solda_mesas_por_dentro", "solda_alma", "compressao_por_contato", "perna_cisalhamento_mm", "perna_arruela_mm", "folga_servico_mm"]],
      ["steel.sec.anchorQualification", ["armadura_de_ancoragem", "aco_ductil", "armadura_suplementar", "concreto_nao_fissurado", "armadura_de_borda", "dispensas"]],
      ["steel.sec.postInstalled", ["sistema_ancoragem", "categoria_aci", "tau_cr_MPa", "tau_uncr_MPa", "n_sustentada_kN", "s_min_produto_mm", "c_min_produto_mm", "h_min_produto_mm"]],
    ],
    flexivel: [
      ["steel.sec.columnAnchors", ["perfil", "tipo", "n_chumbadores", "chumbador", "a1_mm", "a2_mm", "a1_x_mm", "d_b_mm", "passo_mm", "d_f_mm"]],
      ["steel.sec.anchorType", ["aco_chumbador", "ancoragem", "e_h_mm", "chapa_na_ponta_mm", "chapa_ponta_esp_mm", "verificar_concreto", "h_ef_mm", "n_rd_fabricante_kN", "por_formula"]],
      ["steel.sec.plate", ["t_placa_mm", "aco_placa", "e_n_mm", "lx_mm", "ly_mm", "a_mm"]],
      ["steel.sec.concreteBlock", ["fck_MPa", "razao_a2_a1", "bloco_x_mm", "bloco_y_mm", "bloco_z_mm", "modo_bloco", "desloc_x_mm", "desloc_y_mm", "graute_rd_MPa"]],
      ["steel.sec.ulsForces", ["combinacao", "n_sd_kN", "m_sd_kNm", "m_sd_y_kNm", "v_sd_kN", "casos"]],
      ["steel.sec.shear", ["cortante", "mu", "b_v_mm", "b_h_mm", "t_pv_mm", "t_arruela_mm", "cisalhamento_penetracao_total"]],
      ["steel.sec.shearTorsion", ["distribuicao", "vx_kN", "vy_kN", "mz_kNm"]],
      ["steel.sec.baseWelds", ["aco_pilar", "eletrodo", "perna_pilar_mm", "solda_mesas_por_dentro", "solda_alma", "compressao_por_contato", "perna_cisalhamento_mm", "perna_arruela_mm", "folga_servico_mm"]],
      ["steel.sec.anchorQualification", ["armadura_de_ancoragem", "aco_ductil", "armadura_suplementar", "concreto_nao_fissurado", "armadura_de_borda", "dispensas"]],
      ["steel.sec.postInstalled", ["sistema_ancoragem", "categoria_aci", "tau_cr_MPa", "tau_uncr_MPa", "n_sustentada_kN", "s_min_produto_mm", "c_min_produto_mm", "h_min_produto_mm"]],
    ],
  },
  estruturas_aco: {
    barra: [
      ["steel.sec.material", ["perfil", "fy_MPa", "fu_MPa", "E_GPa", "G_GPa"]],
      ["steel.sec.memberForces", ["axial", "N_kN", "Mx_kNm", "My_kNm", "V_kN"]],
      ["steel.sec.lengths", ["L_m", "kx", "ky", "kz", "Lb_m", "cb", "soldado", "area_liquida_pct", "ct"]],
    ],
    trelica: [
      ["steel.sec.geometryLoads", ["nos", "elementos"]],
    ],
    portico: [
      ["steel.sec.geometryLoads", ["nos", "elementos"]],
      ["steel.sec.stability", ["segunda_ordem", "carga_nocional_pct", "sentido_nocional", "reducao_rigidez", "altura_referencia_m", "divisor_h"]],
    ],
  },
}
