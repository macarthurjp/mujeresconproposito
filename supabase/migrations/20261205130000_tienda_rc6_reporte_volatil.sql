-- RC6 — corrección incremental (hallada en el E2E web REAL, §32): tienda_reporte registra en la auditoría cada exportación
-- ('informe.exportado', DR-50) pero estaba declarada STABLE. PostgREST ejecuta las funciones STABLE/IMMUTABLE en una transacción
-- de SOLO LECTURA, así que toda exportación desde la web fallaba con «cannot execute INSERT in a read-only transaction».
-- Las auditorías por psql no lo detectaban (allí la transacción es de lectura y escritura).
-- Cambio mínimo: solo la volatilidad. No cambia la definición, los permisos ni ninguna fórmula.
alter function public.tienda_reporte(date, date, text, text, uuid, uuid, boolean, uuid, text) volatile;
