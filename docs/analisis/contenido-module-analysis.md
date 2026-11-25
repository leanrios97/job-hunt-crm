# Módulo Contenido — Análisis (borrador)

Estado: solo análisis, no se escribió código. Última actualización: 2026-11-05.
Engram: `sdd/contenido-module/explore` (exploración), `decision/contenido-module-requirements` (decisiones).

## 1. Objetivo

Un módulo para gestionar el contenido de las redes sociales del dueño. Publica videos y posts para conseguir clientes, y quiere planificar, medir y aprender de ese contenido. Es un **planificador con memoria**, no una herramienta de publicación (todavía).

## 2. Requisitos acordados

- **Varios nichos.** La entidad raíz es un `ContentProject` (uno por nicho). Todo queda dentro de un proyecto: temas, ideas, piezas, roadmap, cuentas, métricas y sugerencias de IA. También se quiere una vista general semanal que abarque todos los proyectos.
- **Cuentas por proyecto.** Cada nicho puede tener sus propias cuentas (por ejemplo, un Instagram distinto por nicho).
- **Una pieza, varias plataformas.** Una pieza madre (el video o la idea) tiene una variante por plataforma y cuenta. Primero Instagram; el resto después, para conseguir más visualizaciones.
- **Roadmap semanal.** Qué grabar y qué publicar cada semana. La fecha de producción y la de publicación son independientes.
- **Métricas manuales por ahora.** Vistas, likes, comentarios, guardados y clics se cargan a mano. Las APIs de las plataformas (Instagram, TikTok, etc.) quedan para más adelante.
- **Memoria de temas.** Ver qué temas ya se trataron y cómo rindió cada uno.
- **Sugerencias con IA (fase 2).** "Haz contenido sobre X", a partir del cruce de temas y resultados. Solo al presionar un botón, con un tope diario en USD y el costo visible en Consumo (mismo patrón que Oportunidades).
- **Separable.** El módulo debe poder extraerse fácilmente a una aplicación independiente en el futuro.
- **Sin clientes por ahora (decidido el 2026-11-06).** El módulo es solo gestión de contenido: no se cargan clientes ni leads, y no hay atribución. Queda fuera del alcance (y se elimina `LeadAttribution` del diseño).
- **No genera ni renderiza contenido (decidido el 2026-11-06).** Guarda el historial de lo ya publicado, las propuestas de contenido nuevo y las métricas. La producción (guiones, imágenes, renders) se hace aparte con el repo externo `videos-ai`, sin ninguna integración con Contenido. De ese repo solo importa el video de la explicación de las automatizaciones (`automatizaciones-reel-rapido`); los otros dos eran pruebas.
- **Propuestas bajo demanda.** Una idea es un título más una breve descripción del contenido a generar. La IA solo propone al presionar un botón, para no gastar tokens de más.
- **Carga del historial.** El usuario ya tiene contenido publicado (y más publicado en otros lugares) que quiere registrar en el módulo. Son unas 8 o 9 publicaciones, así que la carga es manual: no hace falta importación masiva.
- **Exportación a CSV (decidido el 2026-11-06).** Descarga masiva en formato CSV de lo publicado únicamente (publicaciones con sus métricas). No incluye ideas, roadmap ni temas. Solo exportar, no importar.
- **Todo en español (decidido el 2026-11-06).** El contenido está en español y todo lo que se muestre en la interfaz del módulo también.
- **Avisos en la campanita (decidido el 2026-11-06).** La campanita avisa de publicaciones programadas y atrasadas. Esto obliga a tocar `tracker.Notification`, ver el punto de separabilidad más abajo.
- **El agente de chat interactúa con el módulo (decidido el 2026-11-06).** El asistente existente debe poder trabajar con Contenido. Puede hacer CRUD completo (consultar, crear, modificar y eliminar ideas, publicaciones, métricas, etc.), igual que con el resto de los módulos. El comportamiento de confirmación antes de escribir debe seguir la convención ya existente del asistente.

## 3. Arquitectura actual (partes relevantes)

Raíz: `job-hunt-crm/`.

- Backend: Django 5 + DRF + SQLite. Apps actuales: `tracker`, `resume`, `assistant`, `usage`, `opportunities`. Rutas en `backend/config/urls.py`, apps en `backend/config/settings.py`.
- Frontend: Vite + React + TS + React Router + TanStack Query + Tailwind v4 + i18next (es por defecto, en).
- Convención de módulos del frontend (por ejemplo `frontend/src/modules/prospects`): `index.ts`, `keys.ts`, `api.ts`, `hooks.ts`, `model/`, `ui/{list,detail,form}`.
- Fuente única de navegación: `MODULES` en `frontend/src/app/navigation.tsx`; rutas en `frontend/src/app/router.tsx`.
- Consumo (app `usage`): `usage.recording.record_calls(thread_id, calls)` registra las llamadas y `usage.spend.spent_usd(prefix, since)` entrega el gasto por funcionalidad. Un prefijo `content:` puede seguir el patrón de `opportunity:`, con su propio modelo y tope diario configurables.
- Docker: `backend`, `backup` (diario), `scheduler` (ciclo horario agregado para Oportunidades) y `frontend` (nginx, 127.0.0.1:8080). Una base SQLite del CRM en el volumen `crm-data`; `assistant.sqlite3` es aparte y no tiene respaldo. No hay autenticación: solo uso local.

## 4. Diseño propuesto

### Entidades (borrador)

| Entidad | Propósito |
|---|---|
| `ContentProject` | Un nicho. Raíz de todo. |
| `Account` | Plataforma + usuario; pertenece a un proyecto. |
| `Topic` | Pilar o tema dentro de un proyecto. Base de la memoria y las sugerencias. |
| `Idea` | Propuesta de contenido: título y breve descripción, opcionalmente ligada a un tema. Se crea a mano o con IA bajo demanda. |
| `Piece` | Contenido madre (formato, gancho, guion, idioma, estado). |
| `PlatformVariant` | Una publicación de una pieza en una `Account` (caption, fechas programada y publicada, URL, estado). |
| `MetricSnapshot` | Métricas manuales por variante y por fecha. |

Flujo de estados (opciones fijas): idea, drafting, ready, scheduled, published, archived.

### Reglas de separabilidad

- App Django autocontenida `content`, con sus propias tablas y migraciones (`content/0001_initial`).
- Sin claves foráneas hacia `tracker`. Por ahora no hay ninguna conexión con prospectos o clientes del CRM.
- Módulo de frontend propio `modules/content` y claves de i18n propias.
- Los avisos de la campanita y las herramientas del asistente son los dos únicos puntos de acoplamiento con el resto del CRM. Se aíslan en una capa de adaptadores delgada (por ejemplo `content/integrations/`), de modo que al separar el módulo se eliminen o reemplacen sin tocar el dominio. Cuidado con `tracker.Notification`: su CheckConstraint `notification_single_target` es el punto compartido más frágil y ya fue extendido por Oportunidades.
- Usar un nombre de código específico (`ContentProject`) para no chocar con otros conceptos de "proyecto"; en pantalla puede decir "Proyecto".

### Fases

1. **MVP:** proyectos, cuentas, temas, ideas, piezas, variantes, roadmap/calendario semanal, métricas manuales, carga del historial ya publicado e historial de temas. Sin archivos adjuntos: solo la URL de la publicación.
2. **Sugerencias y borradores con IA:** solo al presionar un botón, por proyecto, con tope diario y costo visible en Consumo. Requiere suficientes métricas cargadas para ser útil.
3. **Diferido:** publicación por API de las plataformas y métricas automáticas. Fuera de alcance: renderizado de video e integración con `videos-ai`. Cada plataforma exige OAuth y revisión de la app, agrega almacenamiento de tokens en una app sin autenticación y conlleva riesgo con sus términos de uso.

## 5. Riesgo de colisión con Oportunidades

Otro agente está construyendo Oportunidades y edita archivos compartidos. Contenido se integra solo después de que termine y pase su revisión 4R.

Archivos compartidos que un módulo nuevo tocaría:

- `backend/config/settings.py` (INSTALLED_APPS, modelo de IA y tope)
- `backend/config/urls.py`
- `frontend/src/app/navigation.tsx` y `router.tsx`
- `frontend/src/shared/i18n/locales/es.json` y `en.json` (alto riesgo de conflicto)
- `docker-compose.yml`, solo si hace falta un worker (preferir reutilizar el `scheduler` o diferirlo)
- `frontend/nginx.conf`, solo si se suben videos
- `backend/tracker/models.py` (`Notification.Kind` y su CheckConstraint) para los avisos de la campanita
- `backend/assistant/tools/registry.py` y `frontend/src/components/assistant/usePageContext.ts` (`EntityType`) para que el asistente conozca el módulo

Además: `docs/roadmap.md` marca Prospectos como "congelado a la espera de una decisión". No depender de él con una relación fuerte.

## 6. Riesgos

- **Crecimiento del alcance:** son tres productos en uno (calendario editorial, redactor con IA, analítica). Cada fase debe pasar por una compuerta.
- **Costo de IA:** usar un tope por funcionalidad y un modelo económico.
- **Sugerencias débiles:** con pocas métricas cargadas, la salida de la IA será pobre.
- **Seguridad en producción:** respaldar la base de producción antes de cualquier migración; la subida de archivos hace crecer el volumen y los respaldos.

## 7. Preguntas abiertas

Resueltas el 2026-11-06: no hay atribución de clientes por ahora; el módulo organiza y sugiere, no genera contenido (eso lo hace `videos-ai`).

1. ~~Integración con `videos-ai`~~ Descartada: no hay integración. El mapeo del repo queda en Engram (`sdd/contenido-module/videos-ai-map`) por si se retoma.
2. Modelo y tope de IA: ¿se reutiliza el tope diario de Oportunidades o uno separado?
3. ~~Idioma~~ Resuelta: español en contenido e interfaz.
4. ~~Campanita~~ Resuelta: sí avisa de publicaciones programadas y atrasadas.
5. ~~Asistente de chat~~ Resuelta: CRUD completo, como en los demás módulos. Pendiente de verificar en el diseño: cómo maneja hoy el asistente la confirmación de escrituras (`backend/assistant/tools/registry.py`) para replicarlo igual.

## 8. Próximos pasos

1. Responder las preguntas abiertas (primero la 1 y la 3).
2. Esperar a que Oportunidades termine y pase la revisión.
3. Ejecutar `sdd-propose` para el cambio de Contenido y luego spec, diseño y tareas.
