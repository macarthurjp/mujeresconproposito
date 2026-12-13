// Envío de la cola de avisos de la tienda (correos ya registrados por la base en la misma transacción de cada acción).
// No hay tarea programada: lo pide la pantalla tras cada acción, como la web. Un fallo no bloquea la acción.
import { supabase } from '@/lib/supabase';

export async function procesarAvisos() { try { await supabase.functions.invoke('send-store-notifications', { body: { pendientes: true } }); } catch { /* quedan pendientes */ } }
