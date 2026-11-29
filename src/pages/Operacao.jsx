import { useEffect, useState, useRef } from 'react';
import { supabase } from '../lib/supabaseClient';
import MenuLateral from '../components/MenuLateral';
import igoLogo from '../assets/logo-igo-10.png';
import bgEstacionamento from '../assets/estacionamento-bg.jpeg';

const NAVY = '#00167a';
const NAVY_DARK = '#000d47';
const ORANGE = '#f96000';
const LIME = '#a3e635';

// Deixa a placa no padrão do banco: maiúsculas, sem espaços, traços ou símbolos
function normalizarPlaca(s) {
  return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}
// Mostra o tipo do veículo
function tipoLabel(tv) {
  if (tv === 'moto') return 'Moto';
  if (tv === 'carro') return 'Carro';
  return tv || '—';
}
// Ícone "ver detalhes" (olho) em SVG
function IconeOlho() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}
// Ícone de câmera (botão "Ler por foto")
function IconeCamera() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
      <circle cx="12" cy="13" r="4" />
    </svg>
  );
}
// Linha de informação usada no cartão de detalhes
function Info({ label, valor }) {
  return (
    <div style={s.infoRow}>
      <span style={s.infoLabel}>{label}</span>
      <span style={s.infoValue}>{valor ?? '—'}</span>
    </div>
  );
}

// Lê o timestamp do banco (UTC sem fuso) como Date real
function paraData(ts) {
  if (!ts) return null;
  let iso = String(ts).trim().replace(' ', 'T');
  if (!/[zZ]|[+-]\d\d:?\d\d$/.test(iso)) iso += 'Z';
  return new Date(iso);
}

export default function Operacao() {
  const [vagas, setVagas] = useState([]);
  const [ativas, setAtivas] = useState([]);
  const [precos, setPrecos] = useState({}); // chave: `${patio_id}|${tipo}`
  const [placa, setPlaca] = useState('');
  const [modelo, setModelo] = useState('');
  const [tipo, setTipo] = useState('carro'); // carro ou moto
  const [donoNome, setDonoNome] = useState('');
  const [donoTel, setDonoTel] = useState('');
  const [vagaId, setVagaId] = useState('');
  const [placaConhecida, setPlacaConhecida] = useState(false); // veículo já no banco
  const [msg, setMsg] = useState('');
  const [msgTipo, setMsgTipo] = useState('ok'); // 'ok' ou 'erro'
  const [detalhe, setDetalhe] = useState(null); // veículo aberto no cartão de detalhes
  const [saida, setSaida] = useState(null); // fluxo de pagamento: { t, etapa, valor, valorFinal }
  const [lendoPlaca, setLendoPlaca] = useState(false); // leitura de placa por foto (IA)
  const fotoRef = useRef(null);

  useEffect(() => { carregar(); }, []);

  async function carregar() {
    const { data: vs } = await supabase
      .from('vaga')
      .select('id, numero, status')
      .order('numero');
    setVagas(vs ?? []);

    const { data: at } = await supabase
      .from('transacao')
      .select('id, hora_entrada, veiculo:veiculo_id ( placa, modelo, tipo_veiculo, proprietario_nome, proprietario_telefone ), vaga:vaga_id ( numero, patio_id )')
      .is('hora_saida', null)
      .order('hora_entrada', { ascending: false });
    setAtivas(at ?? []);

    // Tabela de preços (para estimar o valor antes de confirmar a saída)
    const { data: tp } = await supabase
      .from('tabela_preco')
      .select('patio_id, tipo_veiculo, valor_hora, valor_fracao, tolerancia_minutos');
    const mapa = {};
    (tp ?? []).forEach((p) => { mapa[`${p.patio_id}|${p.tipo_veiculo}`] = p; });
    setPrecos(mapa);
  }

  function aviso(texto, tipo = 'ok') {
    setMsg(texto);
    setMsgTipo(tipo);
  }

  // Procura, na lista já carregada, uma estadia em aberto para a placa
  function estadiaEmAberto(p) {
    return ativas.find((a) => a.veiculo?.placa === p);
  }
  function textoJaNoPatio(p, vaga) {
    return `A placa ${p} já está no pátio (vaga ${vaga ?? '—'}). Registre a saída antes de uma nova entrada.`;
  }

  // Autopreenche modelo/tipo/proprietário quando a placa já existe no banco
  async function buscarVeiculo() {
    const p = normalizarPlaca(placa);
    if (!p) { setPlacaConhecida(false); return; }
    // Aviso antecipado: o veículo já está no pátio
    const aberta = estadiaEmAberto(p);
    if (aberta) aviso(textoJaNoPatio(p, aberta.vaga?.numero), 'erro');
    const { data } = await supabase
      .from('veiculo')
      .select('modelo, tipo_veiculo, proprietario_nome, proprietario_telefone')
      .eq('placa', p)
      .maybeSingle();
    if (data) {
      setModelo(data.modelo || '');
      if (data.tipo_veiculo) setTipo(data.tipo_veiculo);
      setDonoNome(data.proprietario_nome || '');
      setDonoTel(data.proprietario_telefone || '');
      setPlacaConhecida(true);
    } else {
      setPlacaConhecida(false);
    }
  }

  // Preenche os dados a partir de uma placa já conhecida (usado após ler por foto)
  async function autopreencherPorPlaca(p) {
    const { data } = await supabase
      .from('veiculo')
      .select('modelo, tipo_veiculo, proprietario_nome, proprietario_telefone')
      .eq('placa', p)
      .maybeSingle();
    if (data) {
      setModelo(data.modelo || '');
      if (data.tipo_veiculo) setTipo(data.tipo_veiculo);
      setDonoNome(data.proprietario_nome || '');
      setDonoTel(data.proprietario_telefone || '');
      setPlacaConhecida(true);
    } else {
      setPlacaConhecida(false);
    }
  }

  // "Ler placa por foto" (IA): envia a imagem para a Edge Function, que chama o Gemini
  async function aoSelecionarFoto(e) {
    const file = e.target.files?.[0];
    e.target.value = ''; // permite selecionar a mesma foto de novo
    if (!file) return;
    setMsg('');
    setLendoPlaca(true);
    try {
      const dataUrl = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = rej;
        r.readAsDataURL(file);
      });
      const base64 = String(dataUrl).split(',')[1];
      const { data, error } = await supabase.functions.invoke('ler-placa', {
        body: { imagem: base64, mime: file.type || 'image/jpeg' },
      });
      if (error) {
        // Tenta extrair a mensagem real retornada pela função
        let detalhe = error.message || 'erro desconhecido';
        try {
          if (error.context && typeof error.context.json === 'function') {
            const body = await error.context.json();
            if (body?.error) detalhe = body.error;
          }
        } catch (_) { /* ignora */ }
        throw new Error(detalhe);
      }
      if (data?.error) throw new Error(data.error);
      const p = normalizarPlaca(data?.placa);
      if (!p) { aviso('Não consegui ler a placa na foto. Tente outra imagem ou digite manualmente.', 'erro'); return; }
      setPlaca(p);
      await autopreencherPorPlaca(p);
      const aberta = estadiaEmAberto(p);
      if (aberta) aviso(textoJaNoPatio(p, aberta.vaga?.numero), 'erro');
      else aviso(`Placa lida por foto: ${p}`, 'ok');
    } catch (err) {
      aviso('Erro ao ler a placa: ' + (err?.message || err), 'erro');
    } finally {
      setLendoPlaca(false);
    }
  }

  // Retorna a linha em 'usuario' do usuário logado (para usar como operador)
  async function operadorAtual() {
    const { data: auth } = await supabase.auth.getUser();
    if (!auth?.user) return null;
    const { data } = await supabase
      .from('usuario')
      .select('id')
      .eq('auth_user_id', auth.user.id)
      .single();
    return data;
  }

  async function registrarEntrada(e) {
    e.preventDefault();
    setMsg('');
    try {
      const p = normalizarPlaca(placa);
      if (!p || !vagaId) { aviso('Preencha a placa e escolha uma vaga.', 'erro'); return; }

      // 1) acha o veículo pela placa; se não existir, cria
      let { data: veic } = await supabase.from('veiculo').select('id').eq('placa', p).maybeSingle();

      // 1b) validação: o mesmo veículo não pode ter duas entradas em aberto no pátio.
      // (consulta direta ao banco, para pegar também entradas feitas por outro operador)
      if (veic) {
        const { data: aberta } = await supabase
          .from('transacao')
          .select('id, vaga:vaga_id ( numero )')
          .eq('veiculo_id', veic.id)
          .is('hora_saida', null)
          .limit(1)
          .maybeSingle();
        if (aberta) { aviso(textoJaNoPatio(p, aberta.vaga?.numero), 'erro'); return; }
      }

      if (!veic) {
        const { data: novo, error } = await supabase
          .from('veiculo')
          .insert({ uuid: crypto.randomUUID(), placa: p, modelo: modelo.trim(), tipo_veiculo: tipo, proprietario_nome: donoNome.trim() || null, proprietario_telefone: donoTel.trim() || null })
          .select('id').single();
        if (error) throw error;
        veic = novo;
      }

      // 2) operador (usuário logado)
      const op = await operadorAtual();
      if (!op) { aviso('Não encontrei seu usuário. Recarregue e tente de novo.', 'erro'); return; }

      // 3) função do banco: cria a transação e ocupa a vaga (atômico)
      const { error } = await supabase.rpc('registrar_entrada', {
        p_veiculo_id: veic.id,
        p_vaga_id: Number(vagaId),
        p_operador_id: op.id,
      });
      if (error) throw error;

      setPlaca(''); setModelo(''); setDonoNome(''); setDonoTel(''); setVagaId(''); setPlacaConhecida(false);
      aviso(`Entrada registrada para a placa ${p}!`, 'ok');
      carregar();
    } catch (err) {
      aviso('Erro: ' + err.message, 'erro');
    }
  }

  // Estima o valor a cobrar (mesma regra do banco: tolerância, hora cheia + fração)
  function estimarValor(t) {
    const pr = precos[`${t.vaga?.patio_id}|${t.veiculo?.tipo_veiculo}`];
    const entrada = paraData(t.hora_entrada);
    if (!pr || !entrada) return null;
    const dur = (Date.now() - entrada.getTime()) / 60000; // minutos
    if (dur <= pr.tolerancia_minutos) return 0;
    const horas = Math.floor(dur / 60);
    const resto = dur - horas * 60;
    return horas * Number(pr.valor_hora) + (resto > 0 ? Number(pr.valor_fracao) : 0);
  }

  // Passo 1 do fluxo de saída: mostra a tela de pagamento simulado
  function iniciarSaida(t) {
    setMsg('');
    const valor = estimarValor(t);
    setSaida({ t, etapa: 'pagamento', valor });
  }

  // Passo 2: pagamento confirmado -> chama o banco (libera a vaga) -> Acesso Liberado
  async function confirmarPagamento() {
    const t = saida?.t;
    if (!t) return;
    const { data, error } = await supabase.rpc('registrar_saida', { p_transacao_id: t.id });
    if (error) { aviso('Erro ao registrar saída: ' + error.message, 'erro'); setSaida(null); return; }
    const valorFinal = Number(data?.valor_calculado ?? saida.valor ?? 0);
    setSaida({ t, etapa: 'liberado', valor: saida.valor, valorFinal });
    carregar();
  }

  // Simula uma falha de pagamento: NÃO libera a cancela, o carro continua no pátio
  function negarPagamento() {
    setSaida((atual) => (atual ? { ...atual, etapa: 'negado' } : atual));
  }

  function fecharSaida() { setSaida(null); }

  const livres = vagas.filter((v) => v.status === 'livre');

  function horaBR(ts) {
    const d = paraData(ts);
    return d ? d.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : '—';
  }
  function brl(v) {
    if (v == null) return '—';
    return 'R$ ' + Number(v).toFixed(2).replace('.', ',');
  }
  function tempoNoPatio(ts) {
    const d = paraData(ts);
    if (!d) return '—';
    const min = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
    return `${Math.floor(min / 60)}h ${min % 60}m`;
  }

  return (
    <div style={s.page}>
      <div style={s.bgOverlay} />

      <header style={s.nav}>
        <div style={s.navInner}>
          <img src={igoLogo} alt="iGO" style={s.navLogo} />
          <MenuLateral atual="operacao" />
        </div>
      </header>

      <main style={s.content}>
        <div>
          <h1 style={s.title}>Operação do Pátio</h1>
          <p style={s.subtitle}>Registre a entrada e a saída dos veículos.</p>
        </div>

        {msg && (
          <div role="status" style={{ ...s.aviso, ...(msgTipo === 'erro' ? s.avisoErro : s.avisoOk) }}>{msg}</div>
        )}

        {/* Registrar entrada */}
        <div style={s.cardWrapper}>
          <span style={s.bracketTopRight} />
          <div style={s.card}>
            <h2 style={s.sectionTitle}>Registrar entrada</h2>
            <form onSubmit={registrarEntrada} className="op-form">

              {/* Placa + leitura por foto */}
              <div className="op-field op-placa" style={s.field}>
                <label htmlFor="op-placa" style={s.fieldLabel}>Placa *</label>
                <div style={s.placaRow}>
                  <input
                    id="op-placa"
                    className="op-input"
                    style={{ ...s.input, flex: 1, minWidth: 0, fontWeight: 700, letterSpacing: 1.5 }}
                    placeholder="Ex.: ABC1D23"
                    value={placa}
                    required
                    maxLength={7}
                    autoComplete="off"
                    onChange={(e) => { setPlaca(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7)); setPlacaConhecida(false); }}
                    onBlur={buscarVeiculo}
                  />
                  <button type="button" style={{ ...s.btnFoto, opacity: lendoPlaca ? 0.7 : 1 }} onClick={() => fotoRef.current?.click()} disabled={lendoPlaca} title="Ler a placa a partir de uma foto">
                    <IconeCamera />
                    {lendoPlaca ? 'Lendo...' : 'Ler por foto'}
                  </button>
                </div>
                <input ref={fotoRef} type="file" accept="image/*" capture="environment" style={{ display: 'none' }} onChange={aoSelecionarFoto} />
              </div>

              <div className="op-field op-modelo" style={s.field}>
                <label htmlFor="op-modelo" style={s.fieldLabel}>Modelo *</label>
                <input id="op-modelo" className="op-input" style={s.input} placeholder="Ex.: Fiat Uno" value={modelo} required
                  onChange={(e) => setModelo(e.target.value)} />
              </div>

              <div className="op-field op-tipo" style={s.field}>
                <label htmlFor="op-tipo" style={s.fieldLabel}>Tipo</label>
                <select id="op-tipo" className="op-input" style={s.input} value={tipo} onChange={(e) => setTipo(e.target.value)}>
                  <option value="carro">Carro</option>
                  <option value="moto">Moto</option>
                </select>
              </div>

              <div className="op-field op-dono" style={s.field}>
                <label htmlFor="op-dono" style={s.fieldLabel}>Proprietário (opcional)</label>
                <input id="op-dono" className="op-input" style={s.input} placeholder="Ex.: João Silva" value={donoNome}
                  onChange={(e) => setDonoNome(e.target.value)} />
              </div>

              <div className="op-field op-tel" style={s.field}>
                <label htmlFor="op-tel" style={s.fieldLabel}>Telefone (opcional)</label>
                <input id="op-tel" className="op-input" style={s.input} type="tel" placeholder="Ex.: (81) 99999-0000" value={donoTel}
                  onChange={(e) => setDonoTel(e.target.value)} />
              </div>

              <div className="op-field op-vaga" style={s.field}>
                <label htmlFor="op-vaga" style={s.fieldLabel}>Vaga</label>
                <select id="op-vaga" className="op-input" style={s.input} value={vagaId} onChange={(e) => setVagaId(e.target.value)}>
                  <option value="">Escolha uma vaga livre</option>
                  {livres.map((v) => <option key={v.id} value={v.id}>Vaga {v.numero}</option>)}
                </select>
              </div>

              <div className="op-rodape">
                {placaConhecida
                  ? <span style={s.reconhecido}>Veículo reconhecido — dados preenchidos automaticamente.</span>
                  : <span />}
                <button type="submit" className="op-btn" style={s.button}>Registrar entrada</button>
              </div>
            </form>
            {livres.length === 0 && <p style={s.hint}>Nenhuma vaga livre no momento.</p>}
          </div>
        </div>

        {/* Veículos no pátio agora */}
        <div style={s.cardWrapper}>
          <span style={s.bracketBottomLeft} />
          <div style={s.card}>
            <h2 style={s.sectionTitle}>Veículos no pátio agora</h2>
            <div style={s.tableResponsive}>
              <table style={s.table}>
                <thead>
                  <tr>
                    <th style={s.th}>Placa</th>
                    <th style={s.th}>Modelo</th>
                    <th style={s.th}>Tipo</th>
                    <th style={s.th}>Vaga</th>
                    <th style={s.th}>Entrada</th>
                    <th style={s.th}>Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {ativas.map((t) => (
                    <tr key={t.id} style={s.tr}>
                      <td style={s.tdBold}>{t.veiculo?.placa ?? '—'}</td>
                      <td style={s.td}>{t.veiculo?.modelo ?? '—'}</td>
                      <td style={s.td}>{tipoLabel(t.veiculo?.tipo_veiculo)}</td>
                      <td style={s.td}>{t.vaga?.numero ?? '—'}</td>
                      <td style={s.td}>{horaBR(t.hora_entrada)}</td>
                      <td style={s.tdAcoes}>
                        <button style={s.olhoBtn} title="Ver detalhes" aria-label="Ver detalhes" onClick={() => setDetalhe(t)}><IconeOlho /></button>
                        <button style={s.saidaBtn} onClick={() => iniciarSaida(t)}>Registrar saída</button>
                      </td>
                    </tr>
                  ))}
                  {ativas.length === 0 && (
                    <tr><td style={s.td} colSpan={6}>Nenhum veículo no pátio agora.</td></tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Mapa de vagas */}
        <div style={s.cardWrapper}>
          <span style={s.bracketTopRight} />
          <div style={s.card}>
            <h2 style={s.sectionTitle}>Vagas</h2>
            <div style={s.vagasWrap}>
              {vagas.map((v) => (
                <span key={v.id} style={{
                  ...s.vagaTag,
                  background: v.status === 'livre' ? 'rgba(163,230,53,0.15)' : 'rgba(249,96,0,0.15)',
                  color: v.status === 'livre' ? LIME : ORANGE,
                  borderColor: v.status === 'livre' ? 'rgba(163,230,53,0.4)' : 'rgba(249,96,0,0.4)',
                }}>
                  {v.numero} · {v.status}
                </span>
              ))}
              {vagas.length === 0 && <p style={s.hint}>Nenhuma vaga cadastrada.</p>}
            </div>
          </div>
        </div>
      </main>

      {/* Detalhes do veículo */}
      {detalhe && (
        <div style={s.modalOverlay} onClick={() => setDetalhe(null)}>
          <div style={s.modalCard} onClick={(e) => e.stopPropagation()}>
            <div style={s.modalHeader}>
              <h3 style={s.modalTitle}>Detalhes do veículo</h3>
              <button style={s.modalClose} aria-label="Fechar" onClick={() => setDetalhe(null)}>✕</button>
            </div>
            <Info label="Placa" valor={detalhe.veiculo?.placa} />
            <Info label="Modelo" valor={detalhe.veiculo?.modelo} />
            <Info label="Tipo" valor={tipoLabel(detalhe.veiculo?.tipo_veiculo)} />
            <Info label="Proprietário" valor={detalhe.veiculo?.proprietario_nome || 'Não informado'} />
            <Info label="Telefone" valor={detalhe.veiculo?.proprietario_telefone || 'Não informado'} />
            <Info label="Vaga" valor={detalhe.vaga?.numero} />
            <Info label="Entrada" valor={horaBR(detalhe.hora_entrada)} />
          </div>
        </div>
      )}

      {/* Fluxo de saída: pagamento simulado -> acesso liberado/negado */}
      {saida && (
        <div style={s.modalOverlay} onClick={fecharSaida}>
          <div style={s.modalCard} onClick={(e) => e.stopPropagation()}>

            {saida.etapa === 'pagamento' && (
              <>
                <div style={s.modalHeader}>
                  <h3 style={s.modalTitle}>Pagamento da saída</h3>
                  <button style={s.modalClose} aria-label="Fechar" onClick={fecharSaida}>✕</button>
                </div>
                <Info label="Placa" valor={saida.t.veiculo?.placa} />
                <Info label="Vaga" valor={saida.t.vaga?.numero} />
                <Info label="Entrada" valor={horaBR(saida.t.hora_entrada)} />
                <Info label="Permanência" valor={tempoNoPatio(saida.t.hora_entrada)} />
                <div style={s.valorBox}>
                  <span style={s.valorLabel}>Valor a pagar</span>
                  <span style={s.valorGrande}>{saida.valor == null ? 'A calcular' : brl(saida.valor)}</span>
                  <span style={s.valorObs}>Pagamento simulado — nenhuma cobrança real é feita.</span>
                </div>
                <div style={s.botoesLinha}>
                  <button style={s.btnConfirmar} onClick={confirmarPagamento}>Confirmar pagamento</button>
                  <button style={s.btnNegar} onClick={negarPagamento}>Simular falha</button>
                </div>
              </>
            )}

            {saida.etapa === 'liberado' && (
              <div style={s.resultadoBox}>
                <div style={{ ...s.resultadoIcone, background: 'rgba(163,230,53,0.15)', border: '2px solid rgba(163,230,53,0.5)', color: LIME }}>
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
                </div>
                <h3 style={{ ...s.resultadoTitulo, color: LIME }}>Acesso Liberado</h3>
                <p style={s.resultadoTexto}>Pagamento confirmado. Cancela liberada para a placa <strong>{saida.t.veiculo?.placa}</strong>.</p>
                <div style={s.valorBox}>
                  <span style={s.valorLabel}>Valor cobrado</span>
                  <span style={s.valorGrande}>{brl(saida.valorFinal)}</span>
                </div>
                <button style={s.btnConfirmar} onClick={fecharSaida}>Concluir</button>
              </div>
            )}

            {saida.etapa === 'negado' && (
              <div style={s.resultadoBox}>
                <div style={{ ...s.resultadoIcone, background: 'rgba(255,80,80,0.15)', border: '2px solid rgba(255,80,80,0.5)', color: '#ffb4a2' }}>
                  <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18" /><path d="m6 6 12 12" /></svg>
                </div>
                <h3 style={{ ...s.resultadoTitulo, color: '#ffb4a2' }}>Acesso Negado</h3>
                <p style={s.resultadoTexto}>O pagamento não foi confirmado. A cancela permanece fechada e o veículo continua no pátio.</p>
                <div style={s.botoesLinha}>
                  <button style={s.btnConfirmar} onClick={() => setSaida((a) => ({ ...a, etapa: 'pagamento' }))}>Tentar novamente</button>
                  <button style={s.btnNegar} onClick={fecharSaida}>Fechar</button>
                </div>
              </div>
            )}

          </div>
        </div>
      )}

      <style>{`
        *, *::before, *::after { box-sizing: border-box; }
        html, body, #root { margin: 0; width: 100%; min-height: 100vh; }
        /* Neutraliza o estilo global do index.css (largura fixa e texto centralizado) */
        #root { max-width: none; text-align: left; border-inline: none; }

        /* Grade do formulário de entrada (12 colunas) */
        .op-form {
          display: grid;
          grid-template-columns: repeat(12, minmax(0, 1fr));
          gap: 16px 12px;
          align-items: end;
        }
        .op-placa  { grid-column: span 5; }
        .op-modelo { grid-column: span 4; }
        .op-tipo   { grid-column: span 3; }
        .op-dono   { grid-column: span 4; }
        .op-tel    { grid-column: span 4; }
        .op-vaga   { grid-column: span 4; }
        .op-rodape {
          grid-column: 1 / -1;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
        }

        .op-input::placeholder { color: rgba(255,255,255,0.4); }
        .op-input:focus {
          border-color: ${ORANGE} !important;
          box-shadow: 0 0 0 3px rgba(249,96,0,0.25);
        }
        .op-btn:hover:not(:disabled) { filter: brightness(1.08); }

        @media (max-width: 900px) {
          .op-placa  { grid-column: span 12; }
          .op-modelo { grid-column: span 8; }
          .op-tipo   { grid-column: span 4; }
          .op-dono, .op-tel { grid-column: span 6; }
          .op-vaga   { grid-column: span 12; }
        }
        @media (max-width: 600px) {
          .op-form > * { grid-column: 1 / -1 !important; }
          .op-rodape { flex-direction: column-reverse; align-items: stretch; }
          .op-rodape .op-btn { width: 100%; }
        }
      `}</style>
    </div>
  );
}

const s = {
  page: { minHeight: '100vh', width: '100%', position: 'relative', overflowX: 'hidden', backgroundImage: `url(${bgEstacionamento})`, backgroundSize: 'cover', backgroundPosition: 'center', backgroundAttachment: 'fixed', display: 'flex', flexDirection: 'column', fontFamily: "'Inter', system-ui, sans-serif" },
  bgOverlay: { position: 'fixed', inset: 0, background: `linear-gradient(100deg, rgba(0,13,71,0.65) 0%, rgba(0,22,122,0.85) 45%, ${NAVY} 85%, ${NAVY_DARK} 100%)`, zIndex: 0 },
  nav: { position: 'relative', zIndex: 2, padding: '16px clamp(16px, 4vw, 48px)', borderBottom: '1px solid rgba(255,255,255,0.1)', backgroundColor: 'rgba(0,13,71,0.4)', backdropFilter: 'blur(10px)' },
  navInner: { width: '100%', maxWidth: 1200, margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'space-between' },
  navLogo: { height: 60, objectFit: 'contain', mixBlendMode: 'screen' },
  content: { position: 'relative', zIndex: 1, maxWidth: 1200, width: '90%', margin: '0 auto', padding: '32px 0 60px', display: 'flex', flexDirection: 'column', gap: 20 },
  title: { fontSize: 'clamp(24px, 4vw, 32px)', fontWeight: 800, margin: '0 0 6px', color: '#fff', textAlign: 'left', letterSpacing: 'normal' },
  subtitle: { fontSize: 15, color: 'rgba(255,255,255,0.75)', margin: 0, textAlign: 'left' },
  aviso: { padding: '12px 16px', borderRadius: 4, fontSize: 14, fontWeight: 600, backdropFilter: 'blur(14px)' },
  avisoOk: { background: 'rgba(163,230,53,0.12)', border: '1px solid rgba(163,230,53,0.4)', color: LIME },
  avisoErro: { background: 'rgba(255,80,80,0.12)', border: '1px solid rgba(255,80,80,0.4)', color: '#ffb4a2' },
  cardWrapper: { position: 'relative', width: '100%' },
  card: { padding: 24, borderRadius: 4, background: 'rgba(255,255,255,0.08)', backdropFilter: 'blur(14px)', border: '1px solid rgba(255,255,255,0.18)', boxShadow: '0 10px 25px rgba(0,0,0,0.25)', display: 'flex', flexDirection: 'column', gap: 16 },
  sectionTitle: { fontSize: 18, fontWeight: 700, color: '#fff', margin: 0, textAlign: 'left' },
  field: { display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 },
  fieldLabel: { fontSize: 11, fontWeight: 600, color: 'rgba(255,255,255,0.6)', textTransform: 'uppercase', textAlign: 'left' },
  input: { width: '100%', height: 42, padding: '0 12px', borderRadius: 4, border: '1px solid rgba(255,255,255,0.25)', backgroundColor: 'rgba(255,255,255,0.06)', color: '#fff', fontSize: 14, outline: 'none', colorScheme: 'dark', transition: 'border-color 0.2s, box-shadow 0.2s' },
  placaRow: { display: 'flex', gap: 8, alignItems: 'stretch' },
  reconhecido: { margin: 0, fontSize: 13, fontWeight: 600, color: LIME, animation: 'fadeIn 0.35s ease' },
  btnFoto: { flexShrink: 0, display: 'inline-flex', alignItems: 'center', gap: 6, height: 42, padding: '0 12px', borderRadius: 4, border: `1px solid ${ORANGE}`, background: 'rgba(249,96,0,0.12)', color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap' },
  button: { height: 42, padding: '0 22px', borderRadius: 4, border: 'none', backgroundColor: ORANGE, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer', transition: 'filter 0.2s' },
  saidaBtn: { padding: '6px 12px', borderRadius: 4, border: 'none', backgroundColor: ORANGE, color: '#fff', fontSize: 13, fontWeight: 700, cursor: 'pointer' },
  olhoBtn: { background: 'transparent', border: 'none', cursor: 'pointer', marginRight: 8, padding: 4, color: 'rgba(255,255,255,0.85)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', verticalAlign: 'middle' },
  modalOverlay: { position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(3px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16, animation: 'fadeIn 0.2s ease' },
  modalCard: { width: '100%', maxWidth: 420, background: '#0a1f6b', border: '1px solid rgba(255,255,255,0.2)', borderRadius: 8, padding: 24, boxShadow: '0 20px 50px rgba(0,0,0,0.5)', animation: 'popIn 0.2s ease' },
  modalHeader: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 },
  modalTitle: { margin: 0, fontSize: 18, fontWeight: 700, color: '#fff' },
  modalClose: { background: 'transparent', border: 'none', color: '#fff', fontSize: 18, cursor: 'pointer' },
  infoRow: { display: 'flex', justifyContent: 'space-between', gap: 16, padding: '8px 0', borderBottom: '1px solid rgba(255,255,255,0.1)' },
  infoLabel: { fontSize: 13, color: 'rgba(255,255,255,0.6)', fontWeight: 600 },
  infoValue: { fontSize: 14, color: '#fff', textAlign: 'right' },
  valorBox: { marginTop: 14, padding: 16, borderRadius: 6, background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 },
  valorLabel: { fontSize: 12, fontWeight: 600, color: 'rgba(255,255,255,0.6)', textTransform: 'uppercase' },
  valorGrande: { fontSize: 32, fontWeight: 800, color: '#fff' },
  valorObs: { fontSize: 11, color: 'rgba(255,255,255,0.5)' },
  botoesLinha: { display: 'flex', gap: 10, marginTop: 16 },
  btnConfirmar: { flex: 1, padding: '12px 16px', borderRadius: 6, border: 'none', backgroundColor: ORANGE, color: '#fff', fontSize: 14, fontWeight: 700, cursor: 'pointer' },
  btnNegar: { flex: 1, padding: '12px 16px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.3)', background: 'transparent', color: '#fff', fontSize: 14, fontWeight: 600, cursor: 'pointer' },
  resultadoBox: { display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 10, paddingTop: 8 },
  resultadoIcone: { width: 64, height: 64, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center' },
  resultadoTitulo: { margin: 0, fontSize: 22, fontWeight: 800 },
  resultadoTexto: { margin: 0, fontSize: 14, color: 'rgba(255,255,255,0.8)', lineHeight: 1.5 },
  hint: { fontSize: 13, color: 'rgba(255,255,255,0.6)', margin: 0, textAlign: 'left' },
  tableResponsive: { overflowX: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse', textAlign: 'left' },
  th: { padding: '10px 12px', fontSize: 12, fontWeight: 700, color: 'rgba(255,255,255,0.6)', borderBottom: '1px solid rgba(255,255,255,0.15)', textTransform: 'uppercase', textAlign: 'left', whiteSpace: 'nowrap' },
  tr: { borderBottom: '1px solid rgba(255,255,255,0.08)' },
  td: { padding: '12px', fontSize: 13, color: 'rgba(255,255,255,0.85)' },
  tdBold: { padding: '12px', fontSize: 13, fontWeight: 700, color: '#fff' },
  tdAcoes: { padding: '12px', fontSize: 13, color: 'rgba(255,255,255,0.85)', whiteSpace: 'nowrap' },
  vagasWrap: { display: 'flex', flexWrap: 'wrap', gap: 8 },
  vagaTag: { padding: '6px 12px', borderRadius: 20, fontSize: 13, fontWeight: 600, border: '1px solid' },
  bracketTopRight: { position: 'absolute', top: -8, right: -8, width: 24, height: 24, borderTop: `3px solid ${ORANGE}`, borderRight: `3px solid ${ORANGE}`, pointerEvents: 'none', zIndex: 2 },
  bracketBottomLeft: { position: 'absolute', bottom: -8, left: -8, width: 24, height: 24, borderBottom: `3px solid ${ORANGE}`, borderLeft: `3px solid ${ORANGE}`, pointerEvents: 'none', zIndex: 2 },
};