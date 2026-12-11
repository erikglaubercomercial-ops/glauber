/* Conteúdo da seção "Marca" da tela Regras e guias: Manifesto Peregrinos (PDF "Manifesto_Peregrinos_v4", dezembro de 2026).
   Carrega DEPOIS de regras-conteudo.js e só no CRM (a página pública dos influenciadores não usa este arquivo).
   Cada guia daqui segue o mesmo formato dos guias de comissão: { titulo, curto, rotulo, busca, caps: [{ id, titulo, n?, kicker, h1, lead, html }] }.
   • No h1, o trecho entre [[ ]] sai em laranja.
   • Não existe "Li e concordo" para estes guias (só os de comissão têm); por isso mudar o texto aqui NÃO mexe na versão das regras de comissão.
   • Para acrescentar o Manual da marca: criar window.RG_CONTEUDO.guias.manual aqui (ou em outro arquivo carregado depois) e
     listar "manual" na seção "marca" (SECOES) dentro de regras-guias.js. */
(function () {
  "use strict";
  const C = window.RG_CONTEUDO;
  if (!C || !C.guias) return;

  const logoSimbolo = '<img src="assets/logo.png" alt="Símbolo da Peregrinos Intercâmbio">';

  C.guias.manifesto = {
    titulo: "Manifesto Peregrinos",
    curto: "Manifesto",
    rotulo: "dezembro de 2026",
    busca: "Buscar no manifesto… (ex.: valores, oração, aluno)",
    caps: [
      {
        id: "boas-vindas", n: "★", titulo: "Boas-vindas",
        kicker: "Uma palavra do fundador",
        h1: "Antes de tudo, [[bem-vindo ao caminho.]]",
        lead: "",
        html: `
    <div class="mf-hero">
      <span class="mf-chip">Uso interno</span>
      <img class="mf-hero-logo" src="assets/bio-logo-branco.png" alt="Peregrinos Intercâmbio">
      <div class="mf-hero-t">
        <small>Peregrinos Intercâmbio</small>
        <strong>Manifesto</strong>
        <em>O caminho transforma.</em>
      </div>
      <div class="mf-hero-f"><span>Para todos os colaboradores</span><span>Dezembro de 2026</span></div>
    </div>

    <div class="sec mf-carta">
      <div class="mf-destaque"><div>Não vendemos apenas um serviço. <b>Ajudamos alguém a dar um passo importante da vida.</b></div></div>
      <div class="mf-carta-tx">
        <p>O nome Peregrinos Intercâmbio carrega mais do que a ideia de quem viaja para estudar fora. Ele descreve cada um de nós. Não pertencemos a esta terra, nem geográfica nem espiritualmente: estamos de passagem. Mas caminhamos com fé e com propósito.</p>
        <p>Este manifesto existe para que toda pessoa que trabalha aqui saiba quem somos, no que acreditamos e como queremos tratar uns aos outros e cada aluno que confia a nós um passo tão grande.</p>
        <p>O aluno que chega até nós tem um sonho. E o mesmo vale para quem está do nosso lado: cada colaborador tem sonhos pessoais, e estamos aqui para ajudar cada um a construí-los.</p>
        <p>Leia com calma. Volte a este documento sempre que tiver dúvida sobre o que fazer ou como agir. E, acima de tudo, caminhe com a gente.</p>
        <div class="mf-assina"><b>Erik Glauber</b><span>Fundador · Peregrinos Intercâmbio</span></div>
      </div>
    </div>`
      },

      {
        id: "quem-somos", titulo: "Quem somos", n: "1",
        kicker: "01 · Quem somos",
        h1: "Existimos para [[realizar sonhos.]]",
        lead: "",
        html: `
    <div class="sec mf-banner">
      <div class="mf-cita">“Existimos para atender pessoas e ajudar a realizar sonhos. Não vendemos apenas um serviço de intercâmbio: ajudamos alguém a dar um passo importante da vida.”</div>
      <p class="mf-p">Somos a Peregrinos Intercâmbio, uma agência de intercâmbio focada na Europa, com sede em Portugal, Brasil e Irlanda. Somos também uma empresa cristã, que entende a vida como uma peregrinação.</p>
      <div class="mf-sedes"><div><b>Portugal</b><span>Sede</span></div><div><b>Brasil</b><span>Sede</span></div><div><b>Irlanda</b><span>Sede</span></div></div>
    </div>

    <div class="sec">
      <div class="sec-h"><h2>Nossa voz resume o nosso espírito:</h2></div>
      <div class="mf-voz"><div class="v1">O caminho transforma.</div><div class="v2">Somos todos peregrinos.</div><div class="v3">Você pode ir além.</div></div>
    </div>`
      },

      {
        id: "nosso-nome", titulo: "O nosso nome", n: "2",
        kicker: "02 · O nosso nome",
        h1: "Somos todos [[peregrinos.]]",
        lead: "“Peregrinos” tem para nós um sentido duplo. Ele fala de onde estamos e de para onde vamos.",
        html: `
    <div class="mf-duo">
      <div class="q d1"><b>No sentido geográfico</b><p>Somos pessoas em trânsito: mudamos de país, buscamos novos caminhos e novas oportunidades. É a história de cada aluno que atendemos.</p></div>
      <div class="q d2"><b>No sentido espiritual</b><p>Não pertencemos a esta terra. Estamos de passagem, mas caminhamos por fé e com um propósito que é maior do que nós.</p></div>
    </div>

    <div class="sec mf-simbolo">
      <div class="mf-simb-img">${logoSimbolo}</div>
      <div class="mf-simb-tx">
        <div class="sec-h"><h2>O símbolo da marca</h2></div>
        <div><b>A curva</b><p>Conduz o olhar e remete à letra “P” de Peregrinos.</p></div>
        <div><b>O avião de papel</b><p>Movimento, leveza e o início de uma jornada.</p></div>
        <div><b>O caminho</b><p>A trajetória, geográfica e espiritual, de quem parte.</p></div>
      </div>
    </div>

    <p class="mf-fecho">Estamos de passagem, mas caminhamos <span>por fé</span> e com <span>propósito.</span></p>`
      },

      {
        id: "palavra", titulo: "A palavra que nos guia", n: "3",
        kicker: "03 · A palavra que nos guia",
        h1: "Estrangeiros e peregrinos.",
        lead: "1 Pedro 2:11–18",
        html: `
    <div class="sec mf-verso">
      <div class="mf-verso-d"><sup>11</sup> Amados, peço-vos, como a peregrinos e forasteiros, que vos abstenhais das concupiscências carnais, que combatem contra a alma, <sup>12</sup> tendo o vosso viver honesto entre os gentios, para que, naquilo em que falam mal de vós, como de malfeitores, glorifiquem a Deus no Dia da visitação, pelas boas obras que em vós observem.</div>
      <div class="mf-verso-c">
        <p><sup>13</sup> Sujeitai-vos, pois, a toda ordenação humana por amor do Senhor; quer ao rei, como superior;</p>
        <p><sup>14</sup> quer aos governadores, como por ele enviados para castigo dos malfeitores e para louvor dos que fazem o bem.</p>
        <p><sup>15</sup> Porque assim é a vontade de Deus, que, fazendo o bem, façais emudecer a ignorância dos homens insensatos,</p>
        <p><sup>16</sup> como livres, e não tendo a liberdade como capa da malícia, mas como servos de Deus.</p>
        <p><sup>17</sup> Honrai a todos. Amai a fraternidade. Temei a Deus. Honrai o rei.</p>
        <p><sup>18</sup> Vós, servos, sujeitai-vos com todo o temor ao senhor, não somente ao bom e humano, mas também ao mau;</p>
      </div>
      <div class="mf-fonte">Bíblia Almeida Revista e Corrigida (ARC).</div>
    </div>

    <div class="sec mf-sig">
      <div class="sec-h"><h2>O que isso significa para nós</h2></div>
      <p>Somos peregrinos e forasteiros. Por isso, vivemos e trabalhamos de forma honesta e correta, e deixamos que as nossas boas obras falem por nós, diante dos alunos, dos parceiros e uns dos outros.</p>
    </div>`
      },

      {
        id: "valores", titulo: "Nossos valores", n: "4",
        kicker: "04 · Nossos valores",
        h1: "Quatro valores, [[um só jeito de ser.]]",
        lead: "",
        html: `
    <div class="mf-valores">
      <div class="q mf-v v1"><i>01</i><b>Acolhimento</b><p>Quem chega até nós deve sentir que entrou em uma família, especialmente nos primeiros passos.</p></div>
      <div class="q mf-v v2"><i>02</i><b>Generosidade</b><p>Somos uma empresa generosa: bons salários e boas comissões fazem parte de quem somos. A generosidade também é um princípio nas nossas decisões e ações com pessoas de fora da marca, como em doações.</p></div>
      <div class="q mf-v v3"><i>03</i><b>Transparência</b><p>Nunca prometemos o que não podemos cumprir e nunca maquiamos informação para fechar uma venda.</p></div>
      <div class="q mf-v v4"><i>04</i><b>Fé e princípios cristãos</b><p>Carregamos princípios cristãos de forma explícita, inclusive nas parcerias que escolhemos fazer.</p></div>
    </div>
    <p class="mf-fecho">Antes de agir, pergunte: <span>isso é a cara da Peregrinos?</span></p>`
      },

      {
        id: "aluno", titulo: "Como tratamos o aluno", n: "5",
        kicker: "05 · Como tratamos o aluno",
        h1: "Acolhido e ouvido. [[Sempre.]]",
        lead: "O aluno deve sair de cada conversa sentindo que foi acolhido, ouvido e que alguém está do lado dele para resolver.",
        html: `
    <div class="mf-passos">
      <div class="q mf-passo"><span class="mf-n">1</span><b>Atentos para ouvir</b><p>Ouvimos com atenção tudo o que o aluno tem a dizer, sem pressa e sem interromper. Entender de verdade vem antes de responder.</p></div>
      <div class="q mf-passo"><span class="mf-n">2</span><b>Educados e calorosos</b><p>Falamos com a pessoa, nunca com “prezado cliente”. Somos acolhedores como quem recebe alguém em casa, com humor natural e sem perder a autoridade técnica.</p></div>
      <div class="q mf-passo"><span class="mf-n">3</span><b>Dispostos a achar uma solução</b><p>Não deixamos o aluno com o problema. Procuramos o caminho, e quando algo não for possível, dizemos a verdade com cuidado.</p></div>
    </div>
    <p class="mf-fecho">Quem chega até nós dá um passo importante da vida. <span>Nosso trabalho é caminhar ao lado dele.</span></p>`
      },

      {
        id: "equipe", titulo: "Como tratamos a equipe", n: "6",
        kicker: "06 · Como tratamos a equipe",
        h1: "Cada pessoa [[tem um sonho.]]",
        lead: "Todos são seres humanos com sonhos pessoais. Estamos aqui para ajudar cada um a construir o seu.",
        html: `
    <div class="mf-passos">
      <div class="q mf-passo"><span class="mf-n">1</span><b>Todos podem crescer, por mérito</b><p>Acreditamos na meritocracia. Quem entrega, se desenvolve e faz o trabalho certo tem espaço para crescer.</p></div>
      <div class="q mf-passo"><span class="mf-n">2</span><b>Ouvido, treinado e acompanhado</b><p>Cada colaborador é ouvido, recebe treinamento e é acompanhado de perto, e fica livre para alcançar as suas metas.</p></div>
      <div class="q mf-passo"><span class="mf-n">3</span><b>Generosidade na prática</b><p>Bons salários e boas comissões fazem parte de quem somos.</p></div>
      <div class="q mf-passo"><span class="mf-n">4</span><b>Performance, sim. Qualquer meio, não.</b><p>Trabalhamos com metas e resultado, mas isso não significa que topamos tudo para chegar lá.</p></div>
    </div>`
      },

      {
        id: "atitudes", titulo: "O que esperamos de cada um", n: "7",
        kicker: "07 · O que esperamos de cada um",
        h1: "Oito atitudes que [[nos definem.]]",
        lead: "Se a empresa se compromete a ouvir, treinar e acompanhar cada pessoa, também espera algo de cada uma. Estas são as atitudes que sustentam o nosso time.",
        html: `
    <div class="mf-atit">
      <div class="q mf-a"><b>Comunicação</b><p>Falamos com clareza e no tempo certo, com o time e com o aluno.</p></div>
      <div class="q mf-a"><b>Resultado</b><p>Metas existem, e cada um é responsável por entregá-las do jeito certo.</p></div>
      <div class="q mf-a"><b>Oração</b><p>Acreditamos no poder da oração e a cultivamos como equipe: pelos alunos, pela empresa e uns pelos outros.</p></div>
      <div class="q mf-a"><b>Respeito entre colegas</b><p>Tratamos cada colega com honra, na frente e pelas costas.</p></div>
      <div class="q mf-a"><b>Proatividade</b><p>Quem vê um problema ou uma oportunidade age, sem esperar que peçam.</p></div>
      <div class="q mf-a"><b>Lealdade</b><p>Somos fiéis à empresa, ao time e aos alunos que confiam em nós.</p></div>
      <div class="q mf-a"><b>Transparência</b><p>Dizemos a verdade, mesmo quando é difícil, com o aluno, com o time e com a liderança.</p></div>
      <div class="q mf-a"><b>Generosidade</b><p>Generosidade é um princípio na hora de decidir e agir com pessoas de fora da marca, como em doações e outras ações de ajuda.</p></div>
    </div>`
      },

      {
        id: "limites", titulo: "O que não toleramos", n: "8",
        kicker: "08 · O que não toleramos",
        h1: "Aqui não é [[vale-tudo.]]",
        lead: "Existem linhas que não cruzamos, nem por uma venda, nem por uma meta.",
        html: `
    <div class="sec">
      <div class="sec-h"><h2>Linhas que não cruzamos</h2></div>
      <div class="mf-nao">
        <div>Promessas exageradas</div>
        <div>Informação maquiada</div>
        <div>Comunicação apelativa ou sensualizada</div>
        <div>Topar qualquer coisa para fechar uma venda</div>
        <div>Mentiras entre o time</div>
        <div>Mentiras para com os clientes</div>
        <div>Parcerias ou tom que contrariem os nossos princípios cristãos</div>
      </div>
      <div class="mf-pare">Se a pressão por resultado pedir que você passe dessa linha, <b>pare e fale com a liderança.</b> Nossa palavra vale mais do que qualquer venda.</div>
    </div>

    <div class="sec mf-final">
      <div class="mf-final-v"><span>O caminho transforma.</span><span>Somos todos peregrinos.</span><span>Você pode ir além.</span></div>
      <div class="mf-final-a"><b>Erik Glauber</b><small>Fundador · Peregrinos Intercâmbio</small><small>peregrinosintercambio.com</small></div>
    </div>`
      }
    ]
  };
})();
