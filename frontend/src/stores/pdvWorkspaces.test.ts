import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia, disposePinia } from 'pinia'
import { nextTick } from 'vue'
import { useAuthStore } from './auth'
import { usePdvWorkspaces } from './pdvWorkspaces'
import { pdvAPI, type User, type PdvSaleResponse } from '@/services/api'
import { orderReservations, type OrderComposition } from '@/services/orderReservations'
let pinia: ReturnType<typeof createPinia>
function login(name='Lucas') { const auth=useAuthStore();auth.user={id:name,nome:name,email:name+'@test',role:'ADMIN',ativo:true,sales_scope:'all'} as User;auth.token='token-'+name;auth.status='authenticated';return auth }
const item={item_id:null,item_name:'Private basket',item_sku:null,item_category:null,item_size:null,item_color:null,quantity:1,unit_price_gs:10,original_price_gs:10,original_price:10,sale_currency:'PYG',image_data:null,discount_gs:0,is_avulso:true,location:'loja'}
beforeEach(()=>{sessionStorage.clear();pinia=createPinia();setActivePinia(pinia);login()})
afterEach(()=>{disposePinia(pinia);vi.restoreAllMocks()})
it('switches and closes independently, preserving the other customer and payments',()=>{
 const work=usePdvWorkspaces(),a=work.active!;a.store.addItem(item);a.store.clienteNome='Ana'
 const b=work.create()!;b.store.addItem({...item,item_name:'Bruno item'});b.store.clienteNome='Bruno'
 work.select(a.id);expect(work.active?.store.clienteNome).toBe('Ana');work.close(b.id);expect(a.store.cart).toHaveLength(1)
})
it('restores this operator’s baskets after refresh without restoring stale stock or photos',async()=>{
 const work=usePdvWorkspaces(),tab=work.active!;tab.store.addItem({...item,image_data:'data:privatephoto'});tab.store.clienteNome='Ana'
 window.dispatchEvent(new Event('pagehide'));const stored=sessionStorage.getItem('eleven:pdv:workspaces:v1')!
 expect(stored).not.toContain('privatephoto');expect(stored).not.toContain('token-Lucas')
 disposePinia(pinia);pinia=createPinia();setActivePinia(pinia);login();const restored=usePdvWorkspaces()
 expect(restored.active?.store.cart[0].item_name).toBe('Private basket');expect(restored.active?.store.clienteNome).toBe('Ana')
 useAuthStore().expire();await nextTick();expect(restored.tabs).toEqual([]);expect(sessionStorage.getItem('eleven:pdv:workspaces:v1')).toBeNull()
 login('Sol');expect(restored.active?.store.cart).toEqual([])
})
it('keeps the recovery command durable before sending and blocks closing uncertain tabs',async()=>{
 const work=usePdvWorkspaces(),a=work.active!;a.store.addItem(item)
 vi.spyOn(orderReservations,'compose').mockRejectedValue(new Error('network'))
 const payload={request_id:'retry-key',confirm:true,mode:'quote',action:'save',payments:[],items:[],usd_rate_gs:6000,desconto_gs:0,print_receipt:false,pdv_cliente_id:null} as OrderComposition
 await expect(a.store.saveOrder(payload)).rejects.toThrow('network')
 expect(sessionStorage.getItem('eleven:pdv:workspaces:v1')).toContain('retry-key');expect(work.close(a.id)).toBe(false)
 work.create();expect(a.store.pendingOrder?.request_id).toBe('retry-key')
})
it('finishing customer A while viewing B cannot clear or overwrite B',async()=>{
 let resolve!:(value:PdvSaleResponse)=>void
 vi.spyOn(pdvAPI,'createSale').mockReturnValue(new Promise(r=>{resolve=r}))
 const work=usePdvWorkspaces(),a=work.active!;a.store.addItem(item);const pending=a.store.completeSale()
 expect(work.close(a.id)).toBe(false)
 const b=work.create()!;b.store.addItem({...item,item_name:'B'})
 resolve({id:'sale-A',items:[],payments:[]} as unknown as PdvSaleResponse);await pending
 expect(a.store.cart).toEqual([]);expect(a.store.lastSale?.id).toBe('sale-A');expect(b.store.cart[0].item_name).toBe('B')
})

it('recovers an uncertain sale with the original key and payload after a reload',async()=>{
 const work=usePdvWorkspaces(),a=work.active!;a.store.addItem(item)
 const create=vi.spyOn(pdvAPI,'createSale').mockRejectedValueOnce(new Error('lost response'))
 await expect(a.store.completeSale()).rejects.toThrow('lost response')
 const original=JSON.parse(JSON.stringify(create.mock.calls[0][0]))
 window.dispatchEvent(new Event('pagehide'));disposePinia(pinia);pinia=createPinia();setActivePinia(pinia);login()
 const restored=usePdvWorkspaces().active!.store
 expect(restored.checkoutUncertain).toBe(true);expect(create).toHaveBeenCalledTimes(1)
 create.mockResolvedValueOnce({id:'recovered-sale',items:[],payments:[]} as unknown as PdvSaleResponse)
 await restored.retrySale()
 expect(JSON.parse(JSON.stringify(create.mock.calls[1][0]))).toEqual(original)
 expect(restored.cart).toEqual([]);expect(restored.lastSale?.id).toBe('recovered-sale')
})
