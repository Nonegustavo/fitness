// Faz as letras, os ícones e o ícone do app do relógio, nos dois tamanhos de tela (Forerunner 265 e 265S).
//
//   node relogio/scripts/visual.mjs
//
// O relógio não lê fontes comuns: cada tamanho vira uma imagem com as letras desenhadas e um arquivo
// .fnt que diz onde está cada uma. As letras são as do NoneFit (Barlow Condensed nos números e nos
// nomes, Inter no resto) e os ícones, os do Lucide, também em forma de letra, para o app poder
// desenhar cada um na cor que quiser. Só precisa rodar de novo para mudar um tamanho, uma letra ou um
// ícone; o resultado vai para o git. Precisa do Chromium do teste das telas (npx playwright install chromium).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'

const RELOGIO = path.resolve(import.meta.dirname, '..')
const MODULOS = path.resolve(RELOGIO, '../node_modules')

const DIGITOS = '0123456789'
// O que os textos usam. Um nome com outra letra é escrito na fonte do relógio (Fontes.para, em Tela.mc,
// que tem a mesma lista de ACENTOS).
const ASCII = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join('')
const ACENTOS = 'ÀÁÂÃÇÉÊÍÓÔÕÚÜÑàáâãçéêíóôõúüñºª°·×–…'
const TEXTO = ASCII + ACENTOS

// Cada ícone ocupa uma letra; Icones, em Tela.mc, tem os nomes.
const ICONES = {
  a: 'menu',
  b: 'check',
  c: 'play',
  d: 'plus',
  e: 'minus',
  f: 'arrow-right',
  g: 'rotate-ccw',
  h: 'undo-2',
  i: 'heart',
  j: 'trending-up',
  k: 'cloud-off',
  l: 'timer',
  m: 'pause',
  n: 'pencil',
  o: 'skip-forward',
  p: 'arrow-left-right',
  q: 'trash',
  r: 'x',
  s: 'list',
  t: 'dumbbell',
  u: 'pointer',
}
const CHEIOS = new Set(['play', 'heart', 'pause', 'skip-forward'])

// maiuscula: a altura das maiúsculas (e dos números) em pontos, na tela de 416 e na de 360. Inteira, para
// as letras saírem nítidas. iguais: todos os números com a mesma largura, para o relógio não tremer ao contar.
const FONTES = [
  { id: 'Gigante', familia: 'Barlow', peso: 700, letras: `${DIGITOS}:`, maiuscula: [105, 91], iguais: true },
  { id: 'Grande', familia: 'Barlow', peso: 700, letras: `${DIGITOS},:-`, maiuscula: [78, 67] },
  { id: 'Media', familia: 'Barlow', peso: 700, letras: `${DIGITOS},-`, maiuscula: [53, 46] },
  { id: 'Titulo', familia: 'Barlow', peso: 600, letras: TEXTO, maiuscula: [43, 37], iguais: true },
  { id: 'Nome', familia: 'Barlow', peso: 600, letras: TEXTO, maiuscula: [29, 25], iguais: true },
  { id: 'NomeMenor', familia: 'Barlow', peso: 600, letras: TEXTO, maiuscula: [24, 21], iguais: true },
  { id: 'Texto', familia: 'Inter', peso: 500, letras: TEXTO, maiuscula: [19, 16] },
  { id: 'Rotulo', familia: 'Inter', peso: 600, letras: TEXTO, maiuscula: [15, 13], espaco: 0.07 },
  { id: 'Icones', icones: 2.8, tamanho: [30, 26] },
  { id: 'IconesGrandes', icones: 2.2, tamanho: [48, 42] },
]
// A altura das maiúsculas de cada família, como parte do corpo da letra.
const MAIUSCULA = { Barlow: 0.7, Inter: 0.7273 }
const TELAS = ['416x416', '360x360']

const base64 = (arquivo) => readFileSync(path.join(MODULOS, arquivo)).toString('base64')

/** O desenho de um ícone do Lucide, sem a moldura do SVG. */
function lucide(nome) {
  const fonte = readFileSync(path.join(MODULOS, `lucide-react/dist/esm/icons/${nome}.mjs`), 'utf8')
  const partes = fonte.match(/const __iconData = (\{[\s\S]*?\n\});/)
  if (!partes) throw new Error(`Ícone ${nome} não encontrado`)
  return new Function(`return ${partes[1]}`)()
    .node
    .map(([tag, atributos]) => {
      const texto = Object.entries(atributos)
        .filter(([chave]) => chave !== 'key')
        .map(([chave, valor]) => `${chave}="${valor}"`)
        .join(' ')
      return `<${tag} ${texto}/>`
    })
    .join('')
}

const svg = (nome, tamanho, traco) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${tamanho}" height="${tamanho}" viewBox="0 0 24 24" fill="${
    CHEIOS.has(nome) ? '#fff' : 'none'
  }" stroke="#fff" stroke-width="${traco}" stroke-linecap="round" stroke-linejoin="round">${lucide(nome)}</svg>`

const navegador = await chromium.launch()
const pagina = await navegador.newPage()
await pagina.setContent(`<style>
  ${[600, 700]
    .map(
      (peso) =>
        `@font-face { font-family: Barlow; font-weight: ${peso}; src: url(data:font/woff2;base64,${base64(`@fontsource/barlow-condensed/files/barlow-condensed-latin-${peso}-normal.woff2`)}) }`,
    )
    .join('\n')}
  @font-face { font-family: Inter; font-weight: 100 900; src: url(data:font/woff2;base64,${base64('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')}) }
</style>`)
await pagina.evaluate(() => Promise.all(['600 20px Barlow', '700 20px Barlow', '500 20px Inter', '600 20px Inter'].map((f) => document.fonts.load(f))))

/** Desenha cada letra (ou ícone) em branco e devolve a imagem com todas e as medidas de cada uma. */
function desenhar({ desenhos, fonte, espaco, iguais, base, tamanho }) {
  const LARGURA = 512
  const rascunho = new OffscreenCanvas(8, 8).getContext('2d')
  const medir = (letra) => {
    rascunho.font = fonte
    const m = rascunho.measureText(letra)
    return {
      esquerda: Math.ceil(Math.max(0, m.actualBoundingBoxLeft)),
      direita: Math.ceil(Math.max(0, m.actualBoundingBoxRight)),
      cima: Math.ceil(Math.max(0, m.actualBoundingBoxAscent)),
      baixo: Math.ceil(Math.max(0, m.actualBoundingBoxDescent)),
      avanco: m.width,
    }
  }
  const letras = desenhos.map(({ letra, imagem }) => {
    if (imagem) return { letra, imagem, esquerda: 0, direita: tamanho, cima: tamanho, baixo: 0, avanco: tamanho }
    return { letra, ...medir(letra) }
  })
  const maior = iguais ? Math.round(Math.max(...letras.filter((l) => /\d/.test(l.letra)).map((l) => l.avanco))) : 0
  // Em fileiras, das mais altas às mais baixas, com 1 ponto entre elas.
  const ordem = [...letras].sort((a, b) => b.cima + b.baixo - a.cima - a.baixo)
  let x = 1
  let y = 1
  let fileira = 0
  for (const l of ordem) {
    l.w = l.esquerda + l.direita
    l.h = l.cima + l.baixo
    if (x + l.w + 1 > LARGURA) {
      x = 1
      y += fileira + 1
      fileira = 0
    }
    l.x = x
    l.y = y
    x += l.w + 1
    fileira = Math.max(fileira, l.h)
  }
  const altura = y + fileira + 1
  const tela = new OffscreenCanvas(LARGURA, altura)
  const g = tela.getContext('2d')
  g.fillStyle = '#fff'
  g.font = fonte
  for (const l of letras) {
    if (l.imagem) g.drawImage(l.imagem, l.x, l.y)
    else if (l.w > 0) g.fillText(l.letra, l.x + l.esquerda, l.y + l.cima)
  }
  // Só a transparência importa: quanto cada ponto da letra cobre.
  const pontos = g.getImageData(0, 0, LARGURA, altura).data
  const cobertura = new Array(LARGURA * altura)
  for (let i = 0; i < cobertura.length; i++) cobertura[i] = pontos[i * 4 + 3]
  return {
    largura: LARGURA,
    altura,
    cobertura,
    letras: letras.map((l) => {
      const proprio = Math.round(l.avanco + espaco)
      const numero = iguais && /\d/.test(l.letra)
      return {
        id: l.letra.codePointAt(0),
        x: l.x,
        y: l.y,
        w: l.w,
        h: l.h,
        dx: -l.esquerda + (numero ? Math.round((maior - l.avanco) / 2) : 0),
        dy: base - l.cima,
        avanco: numero ? maior + Math.round(espaco) : proprio,
      }
    }),
  }
}

for (const [i, tela] of TELAS.entries()) {
  const pasta = path.join(RELOGIO, `resources-round-${tela}/fontes`)
  mkdirSync(pasta, { recursive: true })
  for (const f of FONTES) {
    let altura
    let base
    let pedido
    if (f.icones) {
      altura = base = f.tamanho[i]
      const desenhos = Object.entries(ICONES).map(([letra, nome]) => ({ letra, svg: svg(nome, f.tamanho[i], f.icones) }))
      pedido = { desenhos, fonte: '10px Inter', espaco: 0, iguais: false, base, tamanho: f.tamanho[i] }
    } else {
      const maiuscula = f.maiuscula[i]
      const corpo = maiuscula / MAIUSCULA[f.familia]
      // A linha fica com o meio das maiúsculas bem no centro, para "centrado na vertical" ser o que se vê.
      const sobra = Math.ceil(corpo * (f.letras === TEXTO ? 0.27 : 0.17))
      altura = maiuscula + 2 * sobra
      base = maiuscula + sobra
      pedido = {
        desenhos: [...f.letras].map((letra) => ({ letra })),
        fonte: `${f.peso} ${corpo}px ${f.familia}`,
        espaco: corpo * (f.espaco ?? 0),
        iguais: f.iguais === true,
        base,
      }
    }
    const feito = await pagina.evaluate(
      async ([pedido, codigo]) => {
        for (const d of pedido.desenhos) {
          if (!d.svg) continue
          const imagem = new Image()
          imagem.src = `data:image/svg+xml;utf8,${encodeURIComponent(d.svg)}`
          await imagem.decode()
          d.imagem = imagem
        }
        return new Function(`return (${codigo})`)()(pedido)
      },
      [pedido, desenhar.toString()],
    )
    const nome = f.id.toLowerCase()
    await sharp(Buffer.from(feito.cobertura), { raw: { width: feito.largura, height: feito.altura, channels: 1 } })
      .toColourspace('b-w')
      .png({ compressionLevel: 9 })
      .toFile(path.join(pasta, `${nome}.png`))
    writeFileSync(
      path.join(pasta, `${nome}.fnt`),
      [
        `info face="${f.id}" size=${altura} bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 padding=0,0,0,0 spacing=1,1 outline=0`,
        `common lineHeight=${altura} base=${base} scaleW=${feito.largura} scaleH=${feito.altura} pages=1 packed=0 alphaChnl=1 redChnl=0 greenChnl=0 blueChnl=0`,
        `page id=0 file="${nome}.png"`,
        `chars count=${feito.letras.length}`,
        ...feito.letras.map((l) => `char id=${l.id} x=${l.x} y=${l.y} width=${l.w} height=${l.h} xoffset=${l.dx} yoffset=${l.dy} xadvance=${l.avanco} page=0 chnl=15`),
        '',
      ].join('\n'),
    )
    console.log(`${tela} ${f.id}: ${feito.letras.length} letras, ${feito.largura}×${feito.altura}`)
  }
  writeFileSync(
    path.join(pasta, 'fontes.xml'),
    `<fonts>\n${FONTES.map((f) => `    <font id="${f.id}" filename="${f.id.toLowerCase()}.fnt" antialias="true" />`).join('\n')}\n</fonts>\n`,
  )
}
await navegador.close()

// O ícone do app na lista do relógio (60×60 nos dois modelos): a prancheta do NoneFit num fundo redondo.
const marca = readFileSync(path.join(RELOGIO, '../public/icon.svg'), 'utf8')
const prancheta = marca.slice(marca.indexOf('<g transform='), marca.lastIndexOf('</svg>'))
await sharp(
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60" viewBox="0 0 108 108"><defs><linearGradient id="b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2B2E35"/><stop offset="1" stop-color="#15161A"/></linearGradient></defs><circle cx="54" cy="54" r="53" fill="url(#b)"/><circle cx="54" cy="54" r="52.2" fill="none" stroke="#fff" stroke-opacity=".12" stroke-width="1.6"/>${prancheta}</svg>`,
  ),
)
  .png({ compressionLevel: 9 })
  .toFile(path.join(RELOGIO, 'resources/drawables/launcher_icon.png'))
console.log('Ícone do app: 60×60')
