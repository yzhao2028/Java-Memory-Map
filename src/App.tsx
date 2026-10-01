import { useEffect, useState } from 'react';
import { generateProblemForFamily, type ProblemFamily, type Memory, type Value } from './trace';

const frameX = 30;
const frameWidth = 310;
const objectX = 595;
const objectWidth = 285;
const topY = 75;
const rowHeight = 36;
const headingHeight = 49;
const sectionGap = 18;

function valueLabel(value: Value) {
  if (value.kind === 'uninitialized') return '';
  if (value.kind === 'primitive') return value.text;
  return value.id === null ? 'null' : `→ ${value.id}`;
}

function MemoryDiagram({
  memory,
  hasStarted,
}: {
  memory: Memory;
  hasStarted: boolean;
}) {
  if (!memory.frames.length && !memory.heap.length) {
    return (
      <div className="empty-memory">
        <div className="empty-icon">{'{ }'}</div>
        <strong>Memory map is empty</strong>
        <span>
          {hasStarted
            ? 'No stack frames or objects remain.'
            : 'The program has not started.'}
        </span>
      </div>
    );
  }

  const frames = [...memory.frames].reverse();

  const framePositions = frames.map((item, index) => ({
    item,
    y:
      topY +
      frames.slice(0, index).reduce(
        (sum, previous) =>
          sum +
          headingHeight +
          previous.variables.length * rowHeight +
          sectionGap,
        0,
      ),
  }));

  const objectPositions = memory.heap.map((item, index) => ({
    item,
    y:
      topY +
      memory.heap.slice(0, index).reduce(
        (sum, previous) =>
          sum +
          headingHeight +
          previous.fields.length * rowHeight +
          sectionGap,
        0,
      ),
  }));

  const objectY = new Map(
    objectPositions.map(({ item, y }) => [item.id, y]),
  );

  const frameBottom = Math.max(
    0,
    ...framePositions.map(
      ({ item, y }) => y + headingHeight + item.variables.length * rowHeight,
    ),
  );

  const objectBottom = Math.max(
    0,
    ...objectPositions.map(
      ({ item, y }) => y + headingHeight + item.fields.length * rowHeight,
    ),
  );

  const height = Math.max(420, frameBottom + 48, objectBottom + 48);

  const arrows = framePositions.flatMap(({ item, y }) =>
    item.variables.flatMap((variable, index) => {
      if (
        variable.value.kind !== 'reference' ||
        variable.value.id === null
      ) {
        return [];
      }

      const destination = objectY.get(variable.value.id);
      if (destination === undefined) return [];

      const startY = y + headingHeight + index * rowHeight + rowHeight / 2;
      const endY = destination + headingHeight / 2;

      return [{ key: `${item.id}-${variable.name}`, startY, endY }];
    }),
  );

  // Reference fields live in heap objects, so their arrows start in the heap.
  // Route them around the right edge to keep object fields readable.
  const heapArrows = objectPositions.flatMap(({ item, y }) =>
    item.fields.flatMap((field, index) => {
      if (field.value.kind !== 'reference' || field.value.id === null) return [];
      const destination = objectY.get(field.value.id);
      if (destination === undefined) return [];
      return [{
        key: `heap-${item.id}-${field.name}`,
        startY: y + headingHeight + index * rowHeight + rowHeight / 2,
        endY: destination + headingHeight / 2,
      }];
    }),
  );
  const diagramWidth = heapArrows.length ? 990 + heapArrows.length * 18 : 910;

  return (
    <div
      className="diagram-scroll"
      role="img"
      aria-label={`Memory diagram with ${frames.length} stack frames, ${memory.heap.length} heap objects, and ${arrows.length + heapArrows.length} reference arrows`}
    >
      <svg
        className="diagram"
        viewBox={`0 0 ${diagramWidth} ${height}`}
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          <marker
            id="arrowhead"
            markerWidth="9"
            markerHeight="9"
            refX="7"
            refY="4.5"
            orient="auto"
          >
            <path
              d="M1 1 L7 4.5 L1 8"
              fill="none"
              stroke="#31cbbd"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </marker>
        </defs>

        <text className="region-label" x={frameX} y="42">
          STACK{' '}
          <tspan className="region-count">
            {frames.length} {frames.length === 1 ? 'frame' : 'frames'}
          </tspan>
        </text>

        <text className="region-label" x={objectX} y="42">
          HEAP{' '}
          <tspan className="region-count">
            {memory.heap.length}{' '}
            {memory.heap.length === 1 ? 'object' : 'objects'}
          </tspan>
        </text>

        <line
          x1="456"
          y1="30"
          x2="456"
          y2={height - 27}
          stroke="#26374d"
          strokeDasharray="5 7"
        />

        {framePositions.map(({ item, y }) => (
          <g key={item.id}>
            <rect
              className="frame-body"
              x={frameX}
              y={y}
              width={frameWidth}
              height={headingHeight + item.variables.length * rowHeight}
              rx="10"
            />

            <path
              className="frame-top"
              d={`M ${frameX + 10} ${y} H ${frameX + frameWidth - 10} Q ${frameX + frameWidth} ${y} ${frameX + frameWidth} ${y + 10} V ${y + headingHeight} H ${frameX} V ${y + 10} Q ${frameX} ${y} ${frameX + 10} ${y}`}
            />

            <text className="card-heading" x={frameX + 16} y={y + 30}>
              {item.name}
            </text>

            {item.variables.map((variable, index) => {
              const baseline =
                y + headingHeight + (index + 1) * rowHeight - 12;

              return (
                <g key={variable.name}>
                  {index > 0 && (
                    <line
                      className="row-divider"
                      x1={frameX + 14}
                      x2={frameX + frameWidth - 14}
                      y1={y + headingHeight + index * rowHeight}
                      y2={y + headingHeight + index * rowHeight}
                    />
                  )}

                  <text
                    className="variable-name"
                    x={frameX + 17}
                    y={baseline}
                  >
                    {variable.name}
                  </text>

                  <text
                    className={
                      variable.value.kind === 'reference' &&
                      variable.value.id !== null
                        ? 'reference-value'
                        : 'variable-value'
                    }
                    x={frameX + frameWidth - 19}
                    y={baseline}
                    textAnchor="end"
                  >
                    {valueLabel(variable.value)}
                  </text>
                </g>
              );
            })}
          </g>
        ))}

        {objectPositions.map(({ item, y }) => (
          <g key={item.id}>
            <rect
              className="object-body"
              x={objectX}
              y={y}
              width={objectWidth}
              height={headingHeight + item.fields.length * rowHeight}
              rx="10"
            />

            <path
              className="object-top"
              d={`M ${objectX + 10} ${y} H ${objectX + objectWidth - 10} Q ${objectX + objectWidth} ${y} ${objectX + objectWidth} ${y + 10} V ${y + headingHeight} H ${objectX} V ${y + 10} Q ${objectX} ${y} ${objectX + 10} ${y}`}
            />

            <text className="card-heading" x={objectX + 16} y={y + 30}>
              {item.type}
            </text>

            <text
              className="object-id"
              x={objectX + objectWidth - 17}
              y={y + 30}
              textAnchor="end"
            >
              #{item.id}
            </text>

            {item.fields.map((field, index) => (
              <g key={field.name}>
                {index > 0 && (
                  <line
                    className="row-divider"
                    x1={objectX + 14}
                    x2={objectX + objectWidth - 14}
                    y1={y + headingHeight + index * rowHeight}
                    y2={y + headingHeight + index * rowHeight}
                  />
                )}

                <text
                  className="variable-name"
                  x={objectX + 17}
                  y={y + headingHeight + (index + 1) * rowHeight - 12}
                >
                  {field.name}
                </text>

                <text
                  className={
                    field.value.kind === 'reference' && field.value.id !== null
                      ? 'reference-value'
                      : 'variable-value'
                  }
                  x={objectX + objectWidth - 19}
                  y={y + headingHeight + (index + 1) * rowHeight - 12}
                  textAnchor="end"
                >
                  {valueLabel(field.value)}
                </text>
              </g>
            ))}
          </g>
        ))}

        {arrows.map(({ key, startY, endY }, index) => (
          <path
            key={key}
            className="reference-arrow"
            d={`M ${frameX + frameWidth - 8} ${startY} C ${424 + index * 7} ${startY}, ${520 - index * 7} ${endY}, ${objectX - 7} ${endY}`}
            markerEnd="url(#arrowhead)"
          />
        ))}
        {heapArrows.map(({ key, startY, endY }, index) => (
          <path
            key={key}
            className="reference-arrow"
            d={`M ${objectX + objectWidth - 8} ${startY} C ${955 + index * 18} ${startY}, ${955 + index * 18} ${endY}, ${objectX + objectWidth + 7} ${endY}`}
            markerEnd="url(#arrowhead)"
          />
        ))}
      </svg>
    </div>
  );
}

export default function App() {
  const [problem, setProblem] = useState(() => generateProblemForFamily('primitives'));
  const [index, setIndex] = useState(0);

  const { source, steps } = problem;
  const step = steps[index];
  const lastIndex = steps.length - 1;

  function handleNewProblem() {
    setProblem(generateProblemForFamily(problem.family));
    setIndex(0);
  }

  function handleFamilyChange(family: ProblemFamily) {
    setProblem(generateProblemForFamily(family));
    setIndex(0);
  }

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.altKey || event.ctrlKey || event.metaKey) return;

      const target = event.target;
      if (
        target instanceof HTMLElement &&
        (target.isContentEditable ||
          target.closest('input, textarea, select'))
      ) {
        return;
      }

      if (event.key === 'ArrowRight') {
        event.preventDefault();
        setIndex(value => Math.min(lastIndex, value + 1));
      }

      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        setIndex(value => Math.max(0, value - 1));
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lastIndex]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand-mark">
          <span className="brand-icon">↗</span>
          <span>
            Java Memory Map <em>Lab</em>
          </span>
        </div>
        <span className="prototype-badge">PROTOTYPE · 01</span>
      </header>

      <main>
        <div className="intro">
          <div>
            <h1>See where each value lives.</h1>
            <p>
              Step through a Java program and watch stack frames, heap
              objects, and references change.
            </p>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '12px' }}>
            <label htmlFor="problem-family" style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '13px' }}>
              Problem family
              <select
                id="problem-family"
                value={problem.family}
                onChange={event => handleFamilyChange(event.target.value as ProblemFamily)}
                style={{
                  background: '#152237',
                  color: '#edf5ff',
                  border: '1px solid #34465e',
                  borderRadius: '8px',
                  padding: '10px 12px',
                  font: 'inherit',
                  cursor: 'pointer',
                  maxWidth: '100%',
                }}
              >
                <option value="primitives">Primitive variables and assignments</option>
                <option value="aliasing">Reference Copy</option>
                <option value="two-objects">Two Distinct Objects</option>
                <option value="reassignment-null">Reference reassignment and null</option>
                <option value="constructors">Constructors and initialization</option>
                <option value="object-references">Objects containing references</option>
                <option value="static-primitives">Static methods with primitive parameters</option>
              </select>
            </label>
          <button
            type="button"
            className="new-problem-button"
            onClick={handleNewProblem}
          >
            New problem
          </button>
          </div>
        </div>

        <section
          className="workspace"
          aria-label="Java execution workspace"
        >
          <div className="panel code-panel">
            <div className="panel-heading">
              <div>
                <span className="panel-kicker">SOURCE</span>
                <h2>Demo.java</h2>
              </div>
              <span className="file-pill">JAVA</span>
            </div>

            <div className="code-scroll">
              <pre aria-label="Java source code">
                <code>
                  {source.map((line, lineIndex) => (
                    <span
                      className={`code-line ${
                        step.line === lineIndex + 1 ? 'active-line' : ''
                      }`}
                      key={lineIndex}
                    >
                      <span className="line-number">{lineIndex + 1}</span>
                      <span className="line-text">{line || ' '}</span>
                    </span>
                  ))}
                </code>
              </pre>
            </div>

            <div className="code-footnote">
              The highlighted line is the current execution step.
            </div>
          </div>

          <div className="panel memory-panel">
            <div className="panel-heading">
              <div>
                <span className="panel-kicker">LIVE STATE</span>
                <h2>Memory map</h2>
              </div>
              <span className="map-legend">
                <i /> Reference
              </span>
            </div>

            <MemoryDiagram
              memory={step.memory}
              hasStarted={index > 0}
            />
          </div>
        </section>

        <section className="step-card" aria-label="Execution controls">
          <div className="step-details">
            <div className="step-counter">
              STEP {String(index).padStart(2, '0')}{' '}
              <span>/ {String(lastIndex).padStart(2, '0')}</span>
            </div>
            <h2 aria-live="polite">{step.title}</h2>
            <p>{step.detail}</p>
          </div>

          <div className="step-actions">
            <div className="button-row">
              <button
                type="button"
                onClick={() => setIndex(value => Math.max(0, value - 1))}
                disabled={index === 0}
                aria-label="Previous step"
              >
                ← <span>Back</span>
              </button>

              <button
                type="button"
                className="next-button"
                onClick={() =>
                  setIndex(value => Math.min(lastIndex, value + 1))
                }
                disabled={index === lastIndex}
              >
                <span>Next step</span> →
              </button>

              <button
                type="button"
                onClick={() => setIndex(0)}
                disabled={index === 0}
                aria-label="Restart current problem"
              >
                Restart
              </button>
            </div>

            <div
              className="progress-track"
              role="progressbar"
              aria-label="Execution progress"
              aria-valuenow={index}
              aria-valuemin={0}
              aria-valuemax={lastIndex}
            >
              <div
                style={{
                  width: `${lastIndex > 0 ? (index / lastIndex) * 100 : 0}%`,
                }}
              />
            </div>

            <span className="keyboard-hint">
              Tip: use ← → arrow keys to step
            </span>
          </div>
        </section>
      </main>
    </div>
  );
}
