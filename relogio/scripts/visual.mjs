// Faz os ícones e o ícone do app do relógio, nos dois tamanhos de tela (Forerunner 265 e 265S).
//
//   node relogio/scripts/visual.mjs
//
// As letras do app são as do próprio relógio (Graphics.FONT_...), então aqui ficam só os ícones: os do
// Lucide, em forma de letra (uma imagem com todos e um arquivo .fnt que diz onde está cada um), para o
// app poder desenhar cada um na cor que quiser. Só precisa rodar de novo para mudar um ícone ou um
// tamanho; o resultado vai para o git. Precisa do Chromium do teste das telas (npx playwright install chromium).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright'
import sharp from 'sharp'

const RELOGIO = path.resolve(import.meta.dirname, '..')
const MODULOS = path.resolve(RELOGIO, '../node_modules')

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

// icones: a grossura do traço; tamanho: o lado do ícone em pontos, na tela de 416 e na de 360.
const FONTES = [
  { id: 'Icones', icones: 2.8, tamanho: [30, 26] },
  { id: 'IconesGrandes', icones: 2.2, tamanho: [48, 42] },
]
const TELAS = ['416x416', '360x360']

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

/** Desenha cada ícone em branco e devolve a imagem com todos e onde está cada um. */
function desenhar({ desenhos, tamanho }) {
  const LARGURA = 512
  // Em fileiras, com 1 ponto entre eles.
  let x = 1
  let y = 1
  for (const d of desenhos) {
    if (x + tamanho + 1 > LARGURA) {
      x = 1
      y += tamanho + 1
    }
    d.x = x
    d.y = y
    x += tamanho + 1
  }
  const altura = y + tamanho + 1
  const g = new OffscreenCanvas(LARGURA, altura).getContext('2d')
  for (const d of desenhos) g.drawImage(d.imagem, d.x, d.y)
  // Só a transparência importa: quanto cada ponto do ícone cobre.
  const pontos = g.getImageData(0, 0, LARGURA, altura).data
  const cobertura = new Array(LARGURA * altura)
  for (let i = 0; i < cobertura.length; i++) cobertura[i] = pontos[i * 4 + 3]
  return { largura: LARGURA, altura, cobertura, letras: desenhos.map((d) => ({ id: d.letra.codePointAt(0), x: d.x, y: d.y })) }
}

for (const [i, tela] of TELAS.entries()) {
  const pasta = path.join(RELOGIO, `resources-round-${tela}/fontes`)
  mkdirSync(pasta, { recursive: true })
  for (const f of FONTES) {
    const tamanho = f.tamanho[i]
    const desenhos = Object.entries(ICONES).map(([letra, nome]) => ({ letra, svg: svg(nome, tamanho, f.icones) }))
    const feito = await pagina.evaluate(
      async ([pedido, codigo]) => {
        for (const d of pedido.desenhos) {
          const imagem = new Image()
          imagem.src = `data:image/svg+xml;utf8,${encodeURIComponent(d.svg)}`
          await imagem.decode()
          d.imagem = imagem
        }
        return new Function(`return (${codigo})`)()(pedido)
      },
      [{ desenhos, tamanho }, desenhar.toString()],
    )
    const nome = f.id.toLowerCase()
    await sharp(Buffer.from(feito.cobertura), { raw: { width: feito.largura, height: feito.altura, channels: 1 } })
      .toColourspace('b-w')
      .png({ compressionLevel: 9 })
      .toFile(path.join(pasta, `${nome}.png`))
    writeFileSync(
      path.join(pasta, `${nome}.fnt`),
      [
        `info face="${f.id}" size=${tamanho} bold=0 italic=0 charset="" unicode=1 stretchH=100 smooth=1 aa=1 padding=0,0,0,0 spacing=1,1 outline=0`,
        `common lineHeight=${tamanho} base=${tamanho} scaleW=${feito.largura} scaleH=${feito.altura} pages=1 packed=0 alphaChnl=1 redChnl=0 greenChnl=0 blueChnl=0`,
        `page id=0 file="${nome}.png"`,
        `chars count=${feito.letras.length}`,
        ...feito.letras.map((l) => `char id=${l.id} x=${l.x} y=${l.y} width=${tamanho} height=${tamanho} xoffset=0 yoffset=0 xadvance=${tamanho} page=0 chnl=15`),
        '',
      ].join('\n'),
    )
    console.log(`${tela} ${f.id}: ${feito.letras.length} ícones, ${feito.largura}×${feito.altura}`)
  }
  writeFileSync(
    path.join(pasta, 'fontes.xml'),
    `<fonts>\n${FONTES.map((f) => `    <font id="${f.id}" filename="${f.id.toLowerCase()}.fnt" antialias="true" />`).join('\n')}\n</fonts>\n`,
  )
}
await navegador.close()

// O ícone do app na lista do relógio (60×60 nos dois modelos): só a prancheta do NoneFit, sem fundo, do
// tamanho que cabe. No desenho da marca (24 de lado), ela vai de 3,6 a 20,4 de largura e de 0,5 a 22,6
// de altura.
const marca = readFileSync(path.join(RELOGIO, '../public/icon.svg'), 'utf8')
const prancheta = marca.slice(marca.indexOf('<g transform='), marca.lastIndexOf('</svg>')).replace(/<g transform="[^"]*">/, '<g>')
const LADO = 60
const MARGEM = 3
const escala = (LADO - 2 * MARGEM) / 22.1
await sharp(
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${LADO}" height="${LADO}" viewBox="0 0 ${LADO} ${LADO}"><g transform="translate(${LADO / 2 - 12 * escala} ${LADO / 2 - 11.55 * escala}) scale(${escala})">${prancheta}</g></svg>`,
  ),
)
  .png({ compressionLevel: 9 })
  .toFile(path.join(RELOGIO, 'resources/drawables/launcher_icon.png'))
console.log(`Ícone do app: ${LADO}×${LADO}`)
