import { describe, expect, it } from 'vitest'
import { parseCustomerPaste } from './customerPaste'

describe('Customer details pasted into PDV', () => {
  it('separates labelled details and keeps the address, unit, ZIP and delivery reference together', () => {
    expect(parseCustomerPaste([
      '📦 Dados para envio:', '*Nome completo:* Ana de Souza', 'CPF: 123.456.789-09',
      '📱 WhatsApp: +55 (11) 91234-5678', 'E-mail: pessoa@example.test',
      'Endereço: Rua das Flores, 32', 'Apto 42', 'Bairro: Centro', 'São Paulo - SP', 'CEP: 01310-100',
      'Referência: portão azul',
    ].join('\r\n'))).toEqual({
      nome: 'Ana de Souza', email: 'pessoa@example.test', telefone: '+55 (11) 91234-5678',
      documentos: [{ tipo: 'CPF', numero: '12345678909', pais: 'BR' }],
      endereco: 'Rua das Flores, 32\nApto 42\nBairro: Centro\nSão Paulo - SP\nCEP: 01310-100\nReferência: portão azul',
      incomplete: false,
    })
  })

  it('handles an exported conversation without taking the sender name or number as the customer', () => {
    const parsed = parseCustomerPaste([
      '[12:55, 01/07/2026] +55 11 91234-0000: María Núñez',
      '[01/07/2026, 12:55:37] +55 11 91234-0000: C.I.: 1.234.567',
      '01/07/2026 12:56 - +55 11 91234-0000: Teléfono: +595 981 234567',
      'Dirección: Calle Falsa 321', 'Ciudad del Este',
    ].join('\n'))
    expect(parsed).toEqual({
      nome: 'María Núñez', telefone: '+595 981 234567', documentos: [{ tipo: 'CI', numero: '1234567', pais: 'PY' }],
      endereco: 'Calle Falsa 321\nCiudad del Este', incomplete: false,
    })
  })

  it('supports inline labels, multiple typed documents, and repeated rows', () => {
    expect(parseCustomerPaste('Nome: Júlia Lima, RG: 12.345.678-X | CPF: 123.456.789-09; CPF: 12345678909 Cel: (11) 91234-5678 Endereço: Rua Fictícia 2')).toEqual({
      nome: 'Júlia Lima', telefone: '(11) 91234-5678', documentos: [
        { tipo: 'RG', numero: '12345678X', pais: 'BR' }, { tipo: 'CPF', numero: '12345678909', pais: 'BR' },
      ],
      endereco: 'Rua Fictícia 2', incomplete: false,
    })
  })

  it('keeps CPF, CNPJ, CI and RUC in separate namespaces', () => {
    expect(parseCustomerPaste('Nombre:\nPilar López\nRUC: 80123456-7\nCNPJ: 12.345.678/0001-99')).toEqual({
      nome: 'Pilar López', documentos: [{ tipo: 'RUC', numero: '801234567', pais: 'PY' }, { tipo: 'CNPJ', numero: '12345678000199', pais: 'BR' }],
      endereco: '', incomplete: false,
    })
  })
  it('recognizes shared document and phone labels without using a ZIP as a phone', () => {
    expect(parseCustomerPaste('Nome: Empresa Exemplo\nCPF/CNPJ: 12.345.678/0001-99\nTelefone / WhatsApp: (11) 99999-9999\n00100-123'))
      .toMatchObject({ documentos: [{ tipo: 'CNPJ', pais: 'BR', numero: '12345678000199' }], telefone: '(11) 99999-9999', endereco: '00100-123' })
    expect(parseCustomerPaste('Ana Maria\nEndereço: Rua Exemplo 1')).toMatchObject({ nome: 'Ana Maria', endereco: 'Rua Exemplo 1' })
  })

  it('does not combine different senders from exported WhatsApp messages', () => {
    expect(parseCustomerPaste('[09:30, 17/12/2026] Ana: Nome: Ana Lima\n[09:35, 17/12/2026] Bia: CPF: 12345678909')).toBe('ambiguous')
  })

  it('uses only recognizably formatted unlabelled phones and CPFs', () => {
    expect(parseCustomerPaste("Luísa D'Ávila\n123.456.789-09\n(41) 99999-2345\nRua Exemplo 43\n01010-000"))
      .toMatchObject({ nome: "Luísa D'Ávila", documentos: [{ tipo: 'CPF', numero: '12345678909' }], telefone: '(41) 99999-2345', endereco: 'Rua Exemplo 43\n01010-000' })
    expect(parseCustomerPaste('Nome: Lucas São Tomé\n11912345678\nEndereço: Rua Exemplo'))
      .toEqual({ nome: 'Lucas São Tomé', documentos: [], endereco: 'Rua Exemplo', incomplete: true })
    expect(parseCustomerPaste('Nome: Ana Lima\n00123456789')).toEqual({ nome: 'Ana Lima', documentos: [], endereco: '', incomplete: true })
    expect(parseCustomerPaste('Ana Lima\n595981234567')).toMatchObject({ nome: 'Ana Lima', telefone: '595981234567' })
    expect(parseCustomerPaste('Ana Lima\n5511912345678')).toMatchObject({ nome: 'Ana Lima', telefone: '5511912345678' })
  })

  it('does not create a CPF for missing, zero or malformed numbers', () => {
    expect(parseCustomerPaste('Nome: Ana Lima\nCPF: 000.000.000-00\nTelefone: 123')).toEqual({
      nome: 'Ana Lima', documentos: [], endereco: '', incomplete: true,
    })
    expect(parseCustomerPaste('Nome: Ana Lima\nCPF:\nRua A 25')).toMatchObject({ documentos: [], endereco: 'Rua A 25' })
  })

  it.each(['Rua José Silva 20', 'Avenida Getúlio Vargas\nCEP 30100-000', '11 9', 'Mensagem qualquer', '11912345678', ''])('leaves plain paste untouched for %s', value => {
    expect(parseCustomerPaste(value)).toBeUndefined()
  })

  it.each(['Nome: Ana\nNome: Julia', 'CPF: 123.456.789-09\nCPF: 98765432100', 'Remetente: Ana\nDestinatário: Julia'])('blocks conflicting data from one paste', value => {
    expect(parseCustomerPaste(value)).toBe('ambiguous')
  })
})
