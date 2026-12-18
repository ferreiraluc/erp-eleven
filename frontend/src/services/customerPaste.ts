import type { ClienteDocumento } from './api'
import { normalizeWhatsappPhone } from '@/utils/whatsapp'

export interface PastedCustomer {
  nome?: string
  telefone?: string
  email?: string
  documentos: ClienteDocumento[]
  endereco: string
  incomplete: boolean
}

const labels = {
  nome: /(?:nome|nombre|name)(?: completo| do (?:destinat[áa]rio|cliente)| e sobrenome| y apellido)?|cliente|destinat[áa]ri[oa]/,
  telefone: /(?:telefone(?: celular)?|tel[ée]fono|fone|tel\.?|celular|cel\.?)(?:\s*[/(-]\s*whats(?:app)?\)?)?|whats(?:app)?|zap|phone|contacto|contato/,
  email: /e-?mail|correo(?: electr[óo]nico)?/,
  CPF: /c\.?p\.?f\.?(?:\s*\/\s*cnpj)?/,
  CNPJ: /c\.?n\.?p\.?j\.?/,
  RG: /r\.?g\.?/,
  CI: /c\.?i\.?|c[ée]dula(?: de identidad)?/,
  RUC: /r\.?u\.?c\.?/,
  endereco: /endere[çc]o(?: completo| de entrega)?|direcci[óo]n|address/,
}
type Field = keyof typeof labels
const fields = Object.keys(labels) as Field[]
const matchers = fields.map(field => ({
  field, matcher: new RegExp('^(?:' + labels[field].source + ')(?:\\s*[:=–—-]\\s*|\\s+|$)', 'iu'),
}))
const names = fields.map(field => labels[field].source).join('|')
const inlineLabel = new RegExp('[,;|\\s]{1,8}(?=(?:' + names + ')\\s*[:=])', 'giu')
const chatHeader = /^(?:\[[\d\s,./:apm-]{5,35}\]|\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}\s+-)\s*([^:]{1,100}):\s*/iu
const formattedCpf = /^\d{3}\.\d{3}\.\d{3}-\d{2}$/
const formattedCnpj = /^\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}$/
const email = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/u
const addressStart = /^(?:rua|r\.|av\.?|avenida|travessa|estrada|rodovia|alameda|vila|condom[ií]nio|bairro|cidade|estado|cep|n[uú]mero|complemento|bloco|quadra|calle|avda\.?|barrio|ciudad|pa[ií]s|refer[eê]ncia)(?:\s|:|$)/iu
const looksLikeName = /^[\p{L}’'\-.]+(?:\s+[\p{L}’'\-.]+){1,7}$/u

function readLabel(line: string) {
  for (const { field, matcher } of matchers) {
    const match = matcher.exec(line)
    if (!match) continue
    const value = line.slice(match[0].length).trim()
    return { field, value, combined: field === 'CPF' && match[0].includes('/') }
  }
}

function readDocument(tipo: ClienteDocumento['tipo'], value: string): ClienteDocumento | undefined {
  if (!/^[a-z0-9 ./-]{3,40}$/i.test(value) || !/\d/.test(value)) return
  const numero = value.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (numero.length < 3 || numero.length > 24 || /^(\d)\1+$/.test(numero)) return
  if (tipo === 'CPF' && !/^\d{11}$/.test(numero)) return
  if (tipo === 'CNPJ' && !/^\d{14}$/.test(numero)) return
  if (!/^[A-Z]{0,2}\d+[A-Z]?$/.test(numero)) return
  return { tipo, pais: tipo === 'CI' || tipo === 'RUC' ? 'PY' : 'BR', numero }
}

// Read only the text explicitly pasted by the cashier. No network calls, clipboard
// polling or persistence. A plain address is left to the browser's paste handler.
export function parseCustomerPaste(text: string): PastedCustomer | 'ambiguous' | undefined {
  if (!text.trim() || text.length > 8000) return
  const authors = new Set<string>()
  const lines = text.normalize('NFC')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .split(/\r?\n|\r/)
    .flatMap(line => line.trim().replace(chatHeader, (_, author: string) => {
      authors.add(author.trim().toLowerCase())
      return ''
    }).replace(/\*/g, '')
      .replace(/^[\p{Extended_Pictographic}\uFE0F•\s]+/u, '').split(inlineLabel))
    .map(line => line.trim()).filter(Boolean)
  const result: PastedCustomer = { documentos: [], endereco: '', incomplete: false }
  const address: string[] = []
  let candidateName = '', explicitAddress = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^remitente\b|^remetente\b/iu.test(line)) return 'ambiguous'
    if (/^(?:dados (?:do cliente|para entrega|para envio)|mis datos|bom dia|boa tarde|boa noite|ol[áa])[!,:.]?$/iu.test(line)) continue
    const label = readLabel(line)
    let field = label?.field
    let value = label?.value ?? line
    if (field && !value && lines[i + 1] && !readLabel(lines[i + 1]) && !addressStart.test(lines[i + 1])) value = lines[++i]
    if (label?.combined && value.replace(/\D/g, '').length === 14) field = 'CNPJ'
    if (!field) {
      if (formattedCpf.test(value)) field = 'CPF'
      else if (formattedCnpj.test(value)) field = 'CNPJ'
      else if (email.test(value)) field = 'email'
      // An unlabelled 11-digit number might be a CPF or a mobile phone.
      else if (/^\d{11}$/.test(value)) { result.incomplete = true; continue }
      else if (/^(?:\+|00|55\d{10,11}$|595\d{9,10}$|\(\d{2}\)|09\d{8}$|0?9\d{2}\s|\d{2}\s?\d{4,5}-\d{4}$)/.test(value)
        && /^\+?[\d\s().-]{8,25}$/.test(value) && value.replace(/\D/g, '').length >= 9) field = 'telefone'
      else if (!candidateName && !address.length && !result.nome && looksLikeName.test(line) && !addressStart.test(line)) {
        candidateName = line
        continue
      } else { address.push(line); continue }
    }
    if (field === 'endereco') {
      explicitAddress = true
      if (value) address.push(value)
      continue
    }
    if (!value) continue
    if (field === 'nome' || field === 'email' || field === 'telefone') {
      if ((field === 'nome' && (!/\p{L}/u.test(value) || value.length > 160 || addressStart.test(value)))
        || (field === 'email' && !email.test(value))
        || (field === 'telefone' && !normalizeWhatsappPhone(value, 'BR') && !normalizeWhatsappPhone(value, 'PY'))) {
        result.incomplete = true
        continue
      }
      const previous = result[field]
      if (previous && previous.toLocaleLowerCase() !== value.toLocaleLowerCase()) return 'ambiguous'
      result[field] = value
      continue
    }
    const doc = readDocument(field, value)
    if (!doc) { result.incomplete = true; continue }
    const previous = result.documentos.find(record => record.tipo === doc.tipo)
    if (previous && previous.numero !== doc.numero) return 'ambiguous'
    if (!previous) result.documentos.push(doc)
  }
  if (!result.nome && candidateName && (result.documentos.length || result.telefone || result.email || explicitAddress)) result.nome = candidateName
  if (!result.nome && !result.telefone && !result.email && !result.documentos.length) return
  if (authors.size > 1) return 'ambiguous'
  result.endereco = address.join('\n')
  return result
}
