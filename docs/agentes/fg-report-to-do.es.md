# Gantt del To-Do (fg-report-to-do)

**Comando:** `/fg-report-to-do`
**Fase:** Forward (después de `/reversa-to-do`, antes de `/reversa-coding`)

---

## 📊 El maestro de obras con el cronograma en la pared

El maestro de obras no rehace el proyecto del arquitecto. Toma la lista de trabajos, la clava en la pared como un gráfico y dibuja flechas que muestran qué tiene que esperar a qué. De un vistazo el equipo ve qué trabajos corren en paralelo y qué secuencia define la fecha de entrega. Si algo del proyecto está mal, lo señala, pero no lo cambia por su cuenta.

---

## Qué hace

`fg-report-to-do` convierte el `actions.md` de la feature activa en un diagrama de Gantt en HTML autocontenido, con fases, dependencias, ruta crítica, acciones paralelas y condicionales. Solo lee los artefactos de la feature: no descompone, no audita y no modifica ninguna acción.

La skill extrae las acciones a un JSON temporal, lo valida y arma la página con un script Node.js incluido (`references/build-report.mjs`) sobre una plantilla fija (`references/template.html`). La plantilla calcula la posición de las barras, la holgura y la ruta crítica a partir de las dependencias y duraciones. El JSON temporal queda fuera del repositorio y se borra al final.

Esta skill es del fork `@flaviogarrido/reversa` y no existe en el paquete `reversa` original.

---

## Antes de ejecutar

| Necesita | Si falta |
|----------|----------|
| `.reversa/active-requirements.json` con una feature activa | Se detiene y apunta a `/reversa-requirements` |
| `<feature-dir>/actions.md` | Se detiene y apunta a `/reversa-to-do` |
| Node.js (`node --version`) | Se detiene y explica que la skill requiere Node.js. Nunca arma el HTML a mano. |

---

## Cómo lee el actions.md

| En `actions.md` | En el gráfico |
|-----------------|---------------|
| ID de la acción | Se mantiene tal cual, sin renumerar |
| Columna "Dependências" (`-` = ninguna) | Flechas de dependencia |
| `[//]` en la columna "Paralelismo" | Sello `//` en la barra |
| Descripción con "Condicional", "plano B" o "só se" | Barra discontinua, fuera de la ruta crítica, con la condición en el tooltip |
| Estado `[X]` | Barra atenuada con ✓ y el KPI "concluídas" |
| Sección "Emendas" | Las acciones entran en la fase indicada, o en una fase final "Emendas" |

El `actions.md` no trae tiempos, así que cada acción recibe una duración por regla fija, para que los gráficos sean comparables entre features: **1** para una acción corta (un archivo, cambio localizado, documento) y **2** para una acción con riesgo, varios puntos en el mismo archivo grande, o spike. El eje es esfuerzo relativo, no fechas.

---

## Verificaciones

Antes de armar la página, la skill verifica que toda dependencia exista, que ninguna acción dependa de sí misma, que no haya ciclos, que toda acción pertenezca a una fase listada y que los totales coincidan con el resumen del `actions.md` (total de acciones y total de `[//]`).

Si el problema está en el JSON, corrige el JSON. Si está en el propio `actions.md`, **no** corrige el documento: genera el gráfico igual, lista las inconsistencias en el informe final y recomienda `/reversa-audit`.

---

## Qué muestra la página

- Encabezado con la feature y KPIs: acciones, paralelas, etapas en la ruta crítica, condicionales y, si las hay, concluidas.
- Gantt con franjas por fase, líneas de cuadrícula por etapa, barras coloreadas por fase, flechas curvas de dependencia y el marcador "Pronto".
- Ruta crítica en rojo (barras y flechas).
- Tooltip por barra (ratón o Tab): archivo objetivo, fase, etapas, dependencias y holgura.
- Leyenda y nota "Como ler". Las etiquetas fijas están en portugués; los textos de datos siguen el idioma del chat.
- Tema claro y oscuro según el sistema, sin depender de la red.

---

## Qué produce

| Archivo | Contenido |
|---------|-----------|
| `<feature-dir>/todo-gantt.html` | Diagrama de Gantt autocontenido de las acciones de la feature |

Es el único archivo que la skill escribe. Si ya existe, se sobrescribe, porque es un artefacto derivado que se puede regenerar. `requirements.md`, `roadmap.md` y `actions.md` nunca se modifican. El navegador solo se abre si lo pides.

El informe final trae la ruta del archivo, los totales (acciones, `[//]`, condicionales, tamaño de la ruta crítica), las inconsistencias encontradas, si las hay, y el siguiente paso: `/reversa-audit` si hay inconsistencias, si no `/reversa-coding`.

---

## Cuándo usar

Úsala después de `/reversa-to-do`, cuando quieras ver el orden del trabajo, qué puede correr en paralelo y qué secuencia de acciones marca el ritmo antes de empezar `/reversa-coding`:

```
/fg-report-to-do
```

Para cambiar una acción, edita el `actions.md` a mano o ejecuta `/reversa-to-do` de nuevo, y luego ejecuta `/fg-report-to-do` para regenerar el gráfico.
