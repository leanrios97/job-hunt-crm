# Ideas tomadas de job-seeker

**Fecha del análisis:** 2026-11-10
**Fuente:** https://github.com/galiprandi/job-seeker (licencia MIT, 126 estrellas al momento del análisis)
**Estado:** pendientes, sin priorizar ni agendar. Ninguna está en el [roadmap](../roadmap.md) todavía.

**Punto de retoma (2026-11-10):** falta elegir con cuál arrancar. Se recomendó el banco de respuestas (idea 1). Se pausó porque otro agente está implementando otra funcionalidad en paralelo. Al retomar: debatir el diseño y luego codear con TDD, sin SDD.

## Contexto

job-seeker no es una aplicación: es un conjunto de skills en markdown que un agente de código (Claude Code, Cursor, etc.) lee para buscar y aplicar solo en LinkedIn. El estado vive en Postgres y tiene un dashboard local con kanban.

Este CRM es un producto con backend, interfaz y datos propios, así que no compiten. Lo que sigue son ideas puntuales que sí aportan.

## Ideas pendientes

### 1. Banco de respuestas reutilizables

**Recomendada para empezar** (mayor valor por esfuerzo).

- **Qué:** una tabla de respuestas a preguntas típicas de formularios (expectativa salarial, disponibilidad, visa, modalidad, motivación) con un botón "copiar" dentro de la postulación.
- **Por qué:** evita reescribir lo mismo en cada aplicación. job-seeker aplica la regla de no inventar respuestas: todo sale de datos guardados.
- **Alcance mínimo:** modelo `Answer` (pregunta, respuesta, etiquetas), CRUD en la UI y acceso rápido desde el detalle de una postulación.

### 2. Must-have como filtro duro

- **Qué:** separar las preferencias en "no negociables" (descartan la oportunidad) y "deseables" (suman puntaje). job-seeker los marca como ★ Must, ◆ Strong y ○ Nice.
- **Por qué:** hoy `opportunities/matching.py` mezcla filtros y puntaje por reglas. Un criterio duro explícito vuelve la bandeja más predecible y explica mejor por qué algo se descartó.
- **Alcance mínimo:** extender `SearchPreferences` con una lista de requisitos obligatorios y mostrar el motivo de descarte.

### 3. Perfil de estilo de escritura para respuestas a recruiters

- **Qué:** guardar una descripción del tono propio y usarla para que el asistente redacte borradores de respuesta a recruiters. Siempre con revisión humana antes de enviar.
- **Por qué:** encaja con el ítem 4 del roadmap (asistente). job-seeker lo trata como parte del perfil.
- **Alcance mínimo:** campo de estilo en el perfil y una herramienta del asistente que genere el borrador. Sin envío automático.

### 4. Canal de referidos como fuente

- **Qué:** tratar los contactos internos como un canal de búsqueda más, junto a los portales.
- **Por qué:** permite medir si los referidos responden más que las aplicaciones en frío.
- **Alcance mínimo:** valor `referral` en el origen de la postulación, contacto asociado y su tasa de respuesta en las métricas.
- **Restricción:** el módulo de prospectos está congelado. Esta idea debe vivir en postulaciones, sin tocar nada de prospectos.

### 5. Decisiones de arquitectura (ADR) en el repo

- **Qué:** una carpeta `docs/adr/` con decisiones append-only. Revertir una decisión exige un ADR nuevo que reemplace al anterior.
- **Por qué:** hoy las decisiones viven en la memoria del asistente (Engram). En el repo serían visibles y revisables.
- **Alcance mínimo:** plantilla de ADR y migrar las decisiones vigentes (monolito modular, congelado de prospectos, sin scraping de LinkedIn).

## Descartado

| Idea de job-seeker | Motivo |
| --- | --- |
| Easy Apply automático en LinkedIn | Viola los términos de uso, riesgo de bloqueo de cuenta, y ya se decidió no scrapear LinkedIn. |
| Skills agnósticas al agente | No aplica: la lógica vive en el backend. |
| Kanban por terminal | La interfaz web ya lo cubre mejor. |

## Dónde ya se supera a job-seeker

Métricas con cohortes, tiempo a primera respuesta y deltas por período; scheduler con tope de gasto; deduplicación y regla de recencia en oportunidades; análisis de fit con Claude contra el CV maestro.
