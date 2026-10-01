export type Value =
  | { kind: 'uninitialized' }
  | { kind: 'primitive'; text: string }
  | { kind: 'reference'; id: string | null };
export type Variable = { name: string; value: Value };
export type Frame = { id: string; name: string; variables: Variable[] };
export type HeapObject = { id: string; type: string; fields: Variable[] };
export type Memory = { frames: Frame[]; heap: HeapObject[] };
export type Step = {
  line: number | null;
  title: string;
  detail: string;
  memory: Memory;
};
export type ProblemFamily = 'primitives' | 'aliasing' | 'two-objects' | 'reassignment-null';
export type Problem = {
  family: ProblemFamily;
  source: string[];
  steps: Step[];
};

const primitive = (value: number): Value => ({ kind: 'primitive', text: String(value) });
const reference = (id: string | null): Value => ({ kind: 'reference', id });

function randomValue(excluded: number[] = []): number {
  const choices = Array.from({ length: 1000 }, (_, index) => index + 1)
    .filter(value => !excluded.includes(value));
  return choices[Math.floor(Math.random() * choices.length)];
}

function createProblem(
  family: ProblemFamily,
  initialValue: number,
  secondValue: number,
  updatedValue: number,
): Problem {
  const reassignment = family === 'reassignment-null';
  const distinct = family === 'two-objects' || reassignment;
  const source: string[] = [];
  const lines = new Map<string, number>();
  function add(text: string, key?: string) {
    source.push(text);
    if (key) lines.set(key, source.length);
  }

  add('class Box {');
  add('    int value;');
  add('    Box(int value) {', 'constructor');
  add('        this.value = value;', 'initialize');
  add('    }', 'constructorReturn');
  add('}');
  add('');
  add('public class Demo {');
  if (!reassignment) {
    add('    static void update(Box target) {', 'update');
    add(`        target.value = ${updatedValue};`, 'mutate');
    add('    }', 'updateReturn');
    add('');
  }
  add('    public static void main(String[] args) {', 'main');
  add(`        Box first = new Box(${initialValue});`, 'first');
  add(distinct ? `        Box second = new Box(${secondValue});` : '        Box second = first;', 'second');
  if (reassignment) {
    add('        Box saved = first;', 'save');
    add('        first = second;', 'redirect');
    add('        second = null;', 'nullSecond');
    add(`        first.value = ${updatedValue};`, 'mutateFirst');
    add('        first = null;', 'nullFirst');
    add('        second = saved;', 'restore');
    add('        saved = null;', 'nullSaved');
    add('        second = null;', 'nullLast');
  } else {
    add('        update(second);', 'call');
  }
  add('    }', 'mainReturn');
  add('}');

  const memory: Memory = { frames: [], heap: [] };
  const steps: Step[] = [];

  // Every step owns a snapshot, so later mutations cannot change earlier steps.
  function record(key: string | null, title: string, detail: string) {
    const line = key === null ? null : lines.get(key);
    if (line === undefined) throw new Error(`Missing source line: ${key}`);
    steps.push({
      line,
      title,
      detail,
      memory: {
        frames: memory.frames.map(frame => ({
          ...frame,
          variables: frame.variables.map(variable => ({ ...variable, value: { ...variable.value } })),
        })),
        heap: memory.heap.map(object => ({
          ...object,
          fields: object.fields.map(field => ({ ...field, value: { ...field.value } })),
        })),
      },
    });
  }

  function mainFrame(): Frame {
    const frame = memory.frames.find(item => item.id === 'main');
    if (!frame) throw new Error('Missing frame: main');
    return frame;
  }

  // The caller receives the reference only after the constructor returns.
  function construct(variableName: string, objectId: string, value: number, key: string) {
    memory.heap.push({ id: objectId, type: 'Box', fields: [{ name: 'value', value: primitive(0) }] });
    record(key, `Allocate Box #${objectId}`, 'A new Box is allocated on the heap. Its int field starts at Java’s default value, 0.');

    memory.frames.push({
      id: `constructor-${objectId}`,
      name: 'Box(int value)',
      variables: [
        { name: 'this', value: reference(objectId) },
        { name: 'value', value: primitive(value) },
      ],
    });
    record('constructor', 'Enter the constructor', `this refers to Box #${objectId}. The constructor parameter value contains ${value}.`);

    const object = memory.heap.find(item => item.id === objectId);
    if (!object) throw new Error(`Missing object: ${objectId}`);
    object.fields[0].value = primitive(value);
    record('initialize', 'Initialize the object field', `this.value = value copies ${value} from the constructor parameter into Box #${objectId}.`);

    memory.frames.pop();
    record('constructorReturn', 'Return from the constructor', `The constructor frame disappears. Box #${objectId} remains on the heap.`);

    mainFrame().variables.push({ name: variableName, value: reference(objectId) });
    record(key, `Assign ${variableName}`, `${variableName} now stores a reference to Box #${objectId}.`);
  }

  record(null, 'Ready to start', reassignment
    ? 'Trace reference reassignment and null. Changing a reference changes one variable, not the object or other references. This diagram omits args and its array.'
    : distinct
    ? 'This program creates two distinct Box objects, then updates only the second object.'
    : 'This program creates one Box object and gives two variables references to it.');

  // Omit args and its array from this teaching diagram to focus on Box references.
  memory.frames.push({ id: 'main', name: 'main(String[] args)', variables: [] });
  record('main', 'Enter main', 'The main stack frame is created. The args parameter is omitted from this simplified diagram.');

  construct('first', '1', initialValue, 'first');

  if (distinct) {
    construct('second', '2', secondValue, 'second');
  } else {
    mainFrame().variables.push({ name: 'second', value: reference('1') });
    record('second', 'Copy the reference', 'second receives a copy of first’s reference. Both variables point to Box #1; no new object is created.');
  }

  if (reassignment) {
    const assign = (name: string, id: string | null) => {
      const variable = mainFrame().variables.find(item => item.name === name);
      if (!variable) throw new Error(`Missing variable: ${name}`);
      variable.value = reference(id);
    };

    mainFrame().variables.push({ name: 'saved', value: reference('1') });
    record('save', 'Save the original reference', 'saved receives a copy of first’s reference to Box #1. first and saved point to Box #1; second points to Box #2. No new object is created.');

    assign('first', '2');
    record('redirect', 'Redirect first to Box #2', 'first = second copies the reference to Box #2 into first. first and second now point to Box #2, while saved still points to Box #1. Neither object changes.');

    assign('second', null);
    record('nullSecond', 'Assign null to second', 'second now contains null and has no reference arrow. first still points to Box #2, so Box #2 remains reachable. Setting one reference to null does not affect another reference.');

    const object = memory.heap.find(item => item.id === '2');
    if (!object) throw new Error('Missing object: 2');
    object.fields[0].value = primitive(updatedValue);
    record('mutateFirst', 'Change the object through first', `first is still a valid reference to Box #2, so first.value changes its field to ${updatedValue}. Box #1 keeps ${initialValue}, and second remains null.`);

    assign('first', null);
    record('nullFirst', 'Box #2 becomes unreachable', 'first now contains null. No variable refers to Box #2, so it is eligible for garbage collection. It stays drawn here because losing the last reference does not mean the JVM immediately collects it. saved still reaches Box #1.');

    assign('second', '1');
    record('restore', 'Give second the saved reference', 'second = saved copies the reference to Box #1. second and saved now point to Box #1. A variable containing null can later receive a valid reference; no new object is created.');

    assign('saved', null);
    record('nullSaved', 'Clear the saved reference', 'saved now contains null, but second still points to Box #1. Box #1 remains reachable, and its field value is unchanged.');

    assign('second', null);
    record('nullLast', 'Both Box objects are unreachable', 'All three local references contain null. Both Box objects are eligible for garbage collection, but remain on the heap in this trace until program completion. null is a reference value, not a heap object or an uninitialized variable.');
  } else {
    record('call', 'Call update(second)', distinct
      ? 'The reference stored in second is passed to update. first still points to a separate object.'
      : 'The reference stored in second is passed to update. first and second still point to the same object.');

    const targetId = distinct ? '2' : '1';
    memory.frames.push({ id: 'update', name: 'update(Box target)', variables: [{ name: 'target', value: reference(targetId) }] });
    record('update', 'Enter update', `The update frame is created. target receives a copy of second’s reference to Box #${targetId}.`);

    const target = memory.heap.find(object => object.id === targetId);
    if (!target) throw new Error(`Missing object: ${targetId}`);
    target.fields[0].value = primitive(updatedValue);
    record('mutate', 'Update the object', distinct
      ? `Only Box #2 changes to ${updatedValue}. second observes ${updatedValue}, while first still observes ${initialValue} in Box #1.`
      : `target points to the same object, so both first and second now observe value ${updatedValue}.`);

    memory.frames.pop();
    record('updateReturn', 'Return from update', 'The update frame and its target parameter disappear. The main frame and heap objects remain.');
  }

  memory.frames = [];
  memory.heap = [];
  record('mainReturn', 'main has finished', 'The main frame disappears. This visualizer clears the entire map at program completion; this does not represent immediate JVM garbage collection.');

  return { family, source, steps };
}

// Compatible with useState(generateProblem) and generateProblem() in App.tsx.
export function generateProblem(): Problem {
  const families: ProblemFamily[] = ['primitives', 'aliasing', 'two-objects', 'reassignment-null'];
  return generateProblemForFamily(families[Math.floor(Math.random() * families.length)]);
}

// Also useful when practicing or checking one particular family.
export function generateProblemForFamily(family: ProblemFamily): Problem {
  const initialValue = randomValue();
  const secondValue = randomValue([initialValue]);
  const updatedValue = randomValue([initialValue, secondValue]);
  if (family === 'primitives') {
    return createPrimitiveProblem(initialValue, updatedValue, secondValue);
  }
  return createProblem(family, initialValue, secondValue, updatedValue);
}

function createPrimitiveProblem(initialValue: number, updatedValue: number, increment: number): Problem {
  const source = [
    'public class Demo {',
    '    public static void main(String[] args) {',
    '        int first;',
    '        int second;',
    `        first = ${initialValue};`,
    '        second = first;',
    `        first = ${updatedValue};`,
    '        int total = first + second;',
    '        second = total - second;',
    `        total = second + ${increment};`,
    '    }',
    '}',
  ];
  const variables: Variable[] = [];
  const steps: Step[] = [{
    line: null,
    title: 'Ready to start',
    detail: 'Trace primitive declarations, value copies, reassignment, and arithmetic. Primitive locals live in the main stack frame; this diagram omits args and its array.',
    memory: { frames: [], heap: [] },
  }];

  function record(line: number, title: string, detail: string) {
    steps.push({
      line,
      title,
      detail,
      memory: {
        frames: [{
          id: 'main',
          name: 'main(String[] args)',
          variables: variables.map(variable => ({ ...variable, value: { ...variable.value } })),
        }],
        heap: [],
      },
    });
  }

  record(2, 'Enter main', 'The main stack frame is created. The args parameter is omitted from this simplified diagram.');

  variables.push({ name: 'first', value: { kind: 'uninitialized' } });
  record(3, 'Declare first', 'first is declared but has no assigned value, so its value cell is blank. Java does not give local int variables a default value of 0.');

  variables.push({ name: 'second', value: { kind: 'uninitialized' } });
  record(4, 'Declare second', 'second also has a blank value cell. A local variable must be assigned before its value can be read.');

  variables[0].value = primitive(initialValue);
  record(5, 'Assign first', `first now stores the primitive value ${initialValue} directly in the stack frame.`);

  variables[1].value = primitive(initialValue);
  record(6, 'Copy the primitive value', `second = first copies ${initialValue} into second. Each variable has its own value cell.`);

  variables[0].value = primitive(updatedValue);
  record(7, 'Reassign first', `first changes to ${updatedValue}. second keeps its copied value, ${initialValue}; changing first does not change second.`);

  const total = updatedValue + initialValue;
  variables.push({ name: 'total', value: primitive(total) });
  record(8, 'Declare and initialize total', `first + second evaluates to ${updatedValue} + ${initialValue} = ${total}. That result is stored in total; first and second keep their values.`);

  variables[1].value = primitive(total - initialValue);
  record(9, 'Evaluate before assigning', `The right side uses the old value of second: ${total} - ${initialValue} = ${updatedValue}. Then second is replaced with ${updatedValue}. first and total keep their values.`);

  variables[2].value = primitive(updatedValue + increment);
  record(10, 'Reassign total using arithmetic', `second + ${increment} evaluates to ${updatedValue} + ${increment} = ${updatedValue + increment}. Only total changes.`);

  steps.push({
    line: 11,
    title: 'main has finished',
    detail: 'The main frame and its local variables disappear. The entire memory map is now empty.',
    memory: { frames: [], heap: [] },
  });
  return { family: 'primitives', source, steps };
}
