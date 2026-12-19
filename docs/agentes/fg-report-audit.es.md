# Audit Report (fg-report-audit)

**Comando:** `/fg-report-audit`
**Fase:** Forward (después de `/reversa-audit`, antes de `/reversa-coding`)

---

## 📊 El diseñador que convierte el informe del auditor en un panel

El auditor entrega un informe denso, lleno de tablas. El diseñador no rehace la auditoría ni discute los hallazgos: copia cada número con fidelidad y arma un panel que cualquiera entiende de un vistazo. Si el informe dice tres hallazgos, el panel muestra tres. Si algo no cuadra, el diseñador corrige el panel, nunca el informe.

---

## Qué hace

`fg-report-audit` lee el `audit/cross-check.md` que `/reversa-audit` escribió para la feature activa y lo convierte en una página HTML autocontenida. También lee `requirements.md`, `roadmap.md` y `actions.md`, solo para armar la matriz de cobertura de los requisitos.

No audita, no corrige y no modifica ningún artefacto de la feature, aunque se lo pidas. Para corregir un hallazgo, usa `/reversa-clarify`, `/reversa-plan`, `/reversa-to-do` o edita el archivo a mano.

La página la arma el script de la propia skill (`references/build-report.mjs`) a partir de una plantilla fija (`references/template.html`), por eso tiene el mismo aspecto en todas las features. Requiere Node.js en el PATH.

Esta skill es del fork `@flaviogarrido/reversa` y no existe en el paquete `reversa` original.

---

## Qué muestra la página

| Tarjeta | Contenido |
|---------|-----------|
| Encabezado | ID y nombre de la feature, fecha de la auditoría y un subtítulo corto |
| Hallazgos por severidad | Anillo con el total, barras de CRITICAL, HIGH, MEDIUM y LOW, y el veredicto: `review` (naranja) si hay CRITICAL o HIGH, si no `ok` (verde) |
| Hallazgos | Chips de filtro (Todos, Critical, High, Medium, Low) y la tabla de hallazgos con ID, severidad, descripción y ubicación |
| Cobertura de los requisitos funcionales | Cada `RF-xx` frente a las decisiones `D-xx` del roadmap y las acciones `Txxx`, con su estado |
| Lo que pasó | Una tarjeta por eje de la auditoría con las verificaciones sin problemas |

La página tiene tema claro y oscuro según el sistema y no depende de la red ni de fuentes externas. Las etiquetas fijas de la plantilla están en portugués; los textos extraídos siguen el `chat_language` de `state.json`.

---

## Estado de la cobertura

| Estado | Cuándo |
|--------|--------|
| `gap` | El requisito no tiene decisión o no tiene acción |
| `warn` | Tiene decisión y acción, pero un hallazgo lo cita (se muestra el ID del hallazgo) |
| `ok` | Tiene decisión y acción, y ningún hallazgo |

El orden de precedencia es `gap`, luego `warn`, luego `ok`. La skill nunca inventa cobertura: si no encuentra el vínculo en los documentos, el estado es `gap`.

---

## Cuándo se detiene o avisa

| Situación | Qué pasa |
|-----------|----------|
| Sin `.reversa/active-requirements.json` | Se detiene y señala `/reversa-requirements` |
| Sin `audit/cross-check.md` | Se detiene y señala `/reversa-audit` |
| `cross-check.md` sin la tabla de hallazgos ni el resumen por severidad | Se detiene y sugiere ejecutar `/reversa-audit` de nuevo; no arma la página con datos adivinados |
| Falta `requirements.md`, `roadmap.md` o `actions.md` | Deja fuera la matriz de cobertura y avisa en el informe final |
| Algún artefacto más nuevo que `cross-check.md` | Avisa que la auditoría puede estar desactualizada y sugiere ejecutar `/reversa-audit` de nuevo |
| Node.js no disponible | Se detiene; no escribe el HTML a mano |

---

## Qué produce

| Archivo | Contenido |
|---------|-----------|
| `<feature-dir>/audit/report.html` | Informe visual autocontenido de la auditoría, reescrito por completo en cada ejecución |

Es el único archivo que la skill escribe en el proyecto. El JSON intermedio va a una carpeta temporal fuera del repositorio y se borra al final. El informe final en el chat trae la ruta de la página, el conteo por severidad (el mismo de `cross-check.md`), los avisos, si los hay, y el próximo paso sugerido por la auditoría.

---

## Cuándo usar

Úsala justo después de `/reversa-audit`, cuando quieras revisar los hallazgos, o mostrárselos a alguien, en una página visual en lugar del informe en Markdown:

```
/fg-report-audit
```

Si modificas `requirements.md`, `roadmap.md` o `actions.md`, ejecuta `/reversa-audit` de nuevo antes de generar una página nueva.
