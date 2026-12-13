import { uploadImage } from '@/lib/admin';
import { supabase } from '@/lib/supabase';
import type { Deps } from '@/lib/tienda-articulos-save';

const BUCKET = 'mcp930-images';
const fail = (error: { message: string } | null) => { if (error) throw new Error(error.message); };

/** Dependencias reales: tablas de la tienda (RLS y triggers validan permisos) y el bucket de imágenes existente. */
export const realDeps: Deps = {
  db: {
    insert: async (table, row) => fail((await supabase.from(table).insert(row)).error),
    update: async (table, row, m) => fail((await supabase.from(table).update(row).eq(m.col, m.val)).error),
    remove: async (table, m) => fail((await supabase.from(table).delete().eq(m.col, m.val)).error),
    rpc: async (fn, args) => fail((await supabase.rpc(fn, args)).error),
  },
  upload: (uri, width, height) => uploadImage(uri, { width, height }, 'tienda'),
  removeFile: async (url) => {
    const marker = `/storage/v1/object/public/${BUCKET}/`;
    const i = url.indexOf(marker);
    if (i < 0) return;
    const path = decodeURIComponent(url.slice(i + marker.length).split('?')[0]);
    if (!path.startsWith('tienda/')) return;          // nunca se borran archivos de otros módulos
    fail((await supabase.storage.from(BUCKET).remove([path])).error);
  },
};
