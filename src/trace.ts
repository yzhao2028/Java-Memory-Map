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
export type ProblemFamily = 'primitives' | 'aliasing' | 'two-objects' | 'reassignment-null'
  | 'constructors' | 'object-references' | 'static-primitives';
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
  const families: ProblemFamily[] = ['primitives', 'aliasing', 'two-objects', 'reassignment-null', 'constructors', 'object-references', 'static-primitives'];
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
  if (family === 'static-primitives') {
    return createStaticPrimitiveProblem(initialValue, secondValue, updatedValue);
  }
  if (family === 'constructors') {
    return createConstructorProblem(initialValue, secondValue, updatedValue);
  }
  if (family === 'object-references') {
    return createObjectReferencesProblem(initialValue, secondValue, updatedValue);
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

// These families need several snapshots of one source line (allocation, call,
// constructor return, and assignment). Named lines avoid hard-coded offsets.
function createTrace(family: ProblemFamily) {
  const source: string[] = [];
  const lines = new Map<string, number>();
  const memory: Memory = { frames: [], heap: [] };
  const steps: Step[] = [];

  function add(text: string, key?: string) {
    source.push(text);
    if (key) lines.set(key, source.length);
  }

  function record(key: string | null, title: string, detail: string) {
    const line = key === null ? null : lines.get(key);
    if (line === undefined) throw new Error(`Missing source line: ${key}`);
    steps.push({ line, title, detail, memory: structuredClone(memory) });
  }

  function enterMain() {
    memory.frames.push({ id: 'main', name: 'main(String[] args)', variables: [] });
    record('main', 'Enter main', 'The main frame is created. This teaching diagram omits args and its array.');
  }

  function assignLocal(name: string, value: Value) {
    const main = memory.frames.find(frame => frame.id === 'main');
    if (!main) throw new Error('Missing main frame');
    const variable = main.variables.find(variable => variable.name === name);
    if (variable) variable.value = value;
    else main.variables.push({ name, value });
  }

  function assignField(id: string, name: string, value: Value) {
    const field = memory.heap.find(object => object.id === id)?.fields.find(field => field.name === name);
    if (!field) throw new Error(`Missing field: ${id}.${name}`);
    field.value = value;
  }

  function finish() {
    memory.frames = [];
    memory.heap = [];
    record('mainReturn', 'main has finished', 'The main frame disappears. This visualizer clears the entire map at program completion; this does not represent immediate JVM garbage collection.');
    return { family, source, steps };
  }

  return { add, record, memory, enterMain, assignLocal, assignField, finish };
}

function createStaticPrimitiveProblem(firstValue: number, secondValue: number, increment: number): Problem {
  const { add, record, memory, enterMain, assignLocal, finish } = createTrace('static-primitives');
  add('public class Demo {');
  add('    static int calculate(int first, int second) {', 'method');
  add(`        first = first + ${increment};`, 'changeParameter');
  add('        int total = first + second;', 'total');
  add('        return total;', 'return');
  add('    }');
  add('');
  add('    public static void main(String[] args) {', 'main');
  add(`        int first = ${firstValue};`, 'first');
  add(`        int second = ${secondValue};`, 'second');
  add('        int result;', 'declareResult');
  add('        result = calculate(first, second);', 'firstCall');
  add('        result = calculate(result, first);', 'secondCall');
  add('        int combined = result + second;', 'combined');
  add('    }', 'mainReturn');
  add('}');

  record(null, 'Ready to start', 'Trace static method calls, primitive argument copies, parameter reassignment, local variables, and returned values. This teaching diagram omits args and its array; all displayed values live in stack frames. No static fields are declared.');
  enterMain();
  assignLocal('first', primitive(firstValue));
  record('first', 'Initialize first in main', `first stores ${firstValue} in the main frame.`);
  assignLocal('second', primitive(secondValue));
  record('second', 'Initialize second in main', `second stores ${secondValue} in the main frame.`);
  assignLocal('result', { kind: 'uninitialized' });
  record('declareResult', 'Declare result', 'result has a blank value cell until a method call returns and the assignment completes. Local int variables do not receive a default value of 0.');

  function call(key: string, callNumber: number, firstArgument: number, secondArgument: number) {
    record(key, 'Evaluate the arguments', `The arguments evaluate to ${firstArgument} and ${secondArgument} in main. The assignment to result waits for calculate to return.`);
    const frame: Frame = {
      id: `calculate-${callNumber}`,
      name: 'calculate(int first, int second)',
      variables: [
        { name: 'first', value: primitive(firstArgument) },
        { name: 'second', value: primitive(secondArgument) },
      ],
    };
    memory.frames.push(frame);
    record('method', 'Enter calculate', `A new stack frame receives copies of ${firstArgument} and ${secondArgument}. Its parameters are separate from the variables in main, even when their names match. A static method has no this reference.`);

    const changedFirst = firstArgument + increment;
    frame.variables[0].value = primitive(changedFirst);
    record('changeParameter', 'Reassign the copied parameter', `first becomes ${firstArgument} + ${increment} = ${changedFirst} only in calculate. main.first remains ${firstValue}, main.second remains ${secondValue}, and main.result is not assigned yet.`);

    const returnedValue = changedFirst + secondArgument;
    frame.variables.push({ name: 'total', value: primitive(returnedValue) });
    record('total', 'Calculate the method local', `total stores ${changedFirst} + ${secondArgument} = ${returnedValue} in calculate's frame. The caller's variables remain unchanged.`);
    record('return', 'Evaluate the return value', `return total evaluates to ${returnedValue}. The calculate frame is still shown at this evaluation step; result in main still holds its previous value (or remains blank).`);

    memory.frames.pop();
    record('return', 'Return from calculate', `The calculate frame, its parameters, and total disappear. The value ${returnedValue} is returned to the caller, ready for assignment; it is not a heap object or an extra stack variable.`);
    assignLocal('result', primitive(returnedValue));
    record(key, 'Assign the returned value in main', `result now stores ${returnedValue}. main.first remains ${firstValue} and main.second remains ${secondValue}. Each method invocation creates its own fresh frame.`);
    return returnedValue;
  }

  const firstResult = call('firstCall', 1, firstValue, secondValue);
  const finalResult = call('secondCall', 2, firstResult, firstValue);
  assignLocal('combined', primitive(finalResult + secondValue));
  record('combined', 'Use the result in the caller', `combined = result + second evaluates to ${finalResult} + ${secondValue} = ${finalResult + secondValue}. Both calculate frames have returned; only main remains.`);
  return finish();
}

function createConstructorProblem(initialValue: number, secondValue: number, updatedValue: number): Problem {
  const trace = createTrace('constructors');
  const { add, record, memory, enterMain, assignLocal, assignField, finish } = trace;
  const count = randomValue([initialValue, secondValue, updatedValue]);
  add('class Box {');
  add('    int value;');
  add(`    int count = ${count};`, 'fieldInitializer');
  add('    boolean ready;');
  add('    Box peer;');
  add('');
  add('    Box() {', 'noArgsConstructor');
  add(`        this(${initialValue});`, 'chain');
  add('        this.ready = true;', 'ready');
  add('    }', 'noArgsReturn');
  add('');
  add('    Box(int value) {', 'parameterConstructor');
  add('        this.value = value;', 'setValue');
  add(`        value = ${updatedValue};`, 'changeParameter');
  add('    }', 'parameterReturn');
  add('}');
  add('');
  add('public class Demo {');
  add('    public static void main(String[] args) {', 'main');
  add('        Box first = new Box();', 'first');
  add(`        Box second = new Box(${secondValue});`, 'second');
  add('    }', 'mainReturn');
  add('}');

  record(null, 'Ready to start', 'Trace Java field defaults, an explicit field initializer, constructor parameters, this.field assignments, and constructor chaining with this(...). Both constructors in a chain initialize the same object.');
  enterMain();

  function construct(id: string, local: string, value: number, chained: boolean) {
    memory.heap.push({
      id,
      type: 'Box',
      fields: [
        { name: 'value', value: primitive(0) },
        { name: 'count', value: primitive(0) },
        { name: 'ready', value: { kind: 'primitive', text: 'false' } },
        { name: 'peer', value: reference(null) },
      ],
    });
    record(local, `Allocate Box #${id} with default fields`, 'Before explicit initialization, int fields are 0, boolean fields are false, and reference fields are null. The caller does not receive its reference until construction finishes.');

    if (chained) {
      memory.frames.push({
        id: `constructor-noargs-${id}`,
        name: 'Box()',
        variables: [{ name: 'this', value: reference(id) }],
      });
      record('noArgsConstructor', 'Enter Box()', `The no-argument constructor receives this, a reference to Box #${id}.`);
      record('chain', 'Chain to Box(int value)', `this(${value}) invokes another constructor on the same Box #${id}. It does not allocate a second object.`);
    }

    const parameterFrame: Frame = {
      id: `constructor-int-${id}`,
      name: 'Box(int value)',
      variables: [
        { name: 'this', value: reference(id) },
        { name: 'value', value: primitive(value) },
      ],
    };
    memory.frames.push(parameterFrame);
    record('parameterConstructor', 'Enter Box(int value)', `The parameter value holds ${value} on the stack. this points to Box #${id}, whose field value is still 0. The implicit Object constructor is omitted.`);

    assignField(id, 'count', primitive(count));
    record('fieldInitializer', 'Run the explicit field initializer', `After the implicit superclass constructor, count = ${count} runs before the Box(int value) body. Field initializers run once per object, including when constructors are chained.`);

    assignField(id, 'value', primitive(value));
    record('setValue', 'Copy the parameter into this.value', `this.value names the heap field; value names the constructor parameter. The assignment copies ${value} into Box #${id}.`);

    parameterFrame.variables[1].value = primitive(updatedValue);
    record('changeParameter', 'Reassign only the constructor parameter', `value now holds ${updatedValue} in the constructor frame. Box #${id}.value keeps ${value}; a primitive parameter and an object field have separate value cells.`);

    memory.frames.pop();
    record('parameterReturn', 'Return from Box(int value)', chained
      ? `The parameterized constructor frame disappears. Execution resumes in Box(); both frames referred to Box #${id}.`
      : `The constructor frame disappears. Box #${id} remains on the heap, ready to be assigned to ${local}.`);

    if (chained) {
      assignField(id, 'ready', { kind: 'primitive', text: 'true' });
      record('ready', 'Resume the no-argument constructor', `Box() sets ready to true on the same Box #${id}. The field initializer does not run again.`);
      memory.frames.pop();
      record('noArgsReturn', 'Return from Box()', `The no-argument constructor frame disappears. Construction of Box #${id} is complete.`);
    }

    assignLocal(local, reference(id));
    record(local, `Assign ${local}`, `${local} now points to the completed Box #${id}. Its ready field is ${chained ? 'true' : 'false'}, and peer remains null.`);
  }

  construct('1', 'first', initialValue, true);
  construct('2', 'second', secondValue, false);
  return finish();
}

function createObjectReferencesProblem(initialValue: number, secondValue: number, updatedValue: number): Problem {
  const trace = createTrace('object-references');
  const { add, record, memory, enterMain, assignLocal, assignField, finish } = trace;
  const replacementValue = randomValue([initialValue, secondValue, updatedValue]);
  add('class Box {');
  add('    int value;');
  add('    Box(int value) {', 'boxConstructor');
  add('        this.value = value;', 'boxInitialize');
  add('    }', 'boxReturn');
  add('}');
  add('');
  add('class Holder {');
  add('    Box child;');
  add('    Holder(Box child) {', 'holderConstructor');
  add('        this.child = child;', 'holderInitialize');
  add('    }', 'holderReturn');
  add('}');
  add('');
  add('public class Demo {');
  add('    public static void main(String[] args) {', 'main');
  add(`        Box shared = new Box(${initialValue});`, 'shared');
  add('        Holder first = new Holder(shared);', 'first');
  add('        Holder second = new Holder(shared);', 'second');
  add(`        first.child.value = ${updatedValue};`, 'mutateShared');
  add(`        Box replacement = new Box(${secondValue});`, 'replacement');
  add('        first.child = replacement;', 'replaceChild');
  add(`        first.child.value = ${replacementValue};`, 'mutateReplacement');
  add('        second.child = null;', 'nullChild');
  add('        shared = null;', 'nullShared');
  add('        replacement = null;', 'nullReplacement');
  add('    }', 'mainReturn');
  add('}');

  record(null, 'Ready to start', 'Trace reference fields that point from one heap object to another. Two Holder objects will share a child Box, then one Holder will receive a different child.');
  enterMain();

  function constructBox(id: string, local: string, value: number) {
    memory.heap.push({ id, type: 'Box', fields: [{ name: 'value', value: primitive(0) }] });
    record(local, `Allocate Box #${id}`, 'A Box is allocated on the heap. Its int field initially contains 0.');
    memory.frames.push({
      id: `constructor-${id}`,
      name: 'Box(int value)',
      variables: [{ name: 'this', value: reference(id) }, { name: 'value', value: primitive(value) }],
    });
    record('boxConstructor', 'Enter the Box constructor', `this refers to Box #${id}; the primitive parameter value holds ${value}.`);
    assignField(id, 'value', primitive(value));
    record('boxInitialize', 'Initialize the Box field', `this.value = value copies ${value} into Box #${id}.`);
    memory.frames.pop();
    record('boxReturn', 'Return from the Box constructor', 'The constructor frame disappears; the Box remains on the heap.');
    assignLocal(local, reference(id));
    record(local, `Assign ${local}`, `${local} receives a reference to Box #${id}.`);
  }

  function constructHolder(id: string, local: string) {
    memory.heap.push({ id, type: 'Holder', fields: [{ name: 'child', value: reference(null) }] });
    record(local, `Allocate Holder #${id}`, 'A new Holder is allocated. Its reference field child initially contains null; a child Box is not automatically created.');
    memory.frames.push({
      id: `constructor-${id}`,
      name: 'Holder(Box child)',
      variables: [{ name: 'this', value: reference(id) }, { name: 'child', value: reference('1') }],
    });
    record('holderConstructor', 'Enter the Holder constructor', `this points to Holder #${id}. The parameter child receives a copy of shared’s reference to Box #1.`);
    assignField(id, 'child', reference('1'));
    record('holderInitialize', 'Store a reference in the heap field', `this.child = child copies the reference to Box #1 into Holder #${id}.child. The new heap-to-heap arrow points to the existing Box; the Box itself is not copied.`);
    memory.frames.pop();
    record('holderReturn', 'Return from the Holder constructor', `The constructor frame disappears. Holder #${id}.child still points to Box #1.`);
    assignLocal(local, reference(id));
    record(local, `Assign ${local}`, `${local} points to Holder #${id}, which reaches Box #1 through its child field.`);
  }

  constructBox('1', 'shared', initialValue);
  constructHolder('2', 'first');
  constructHolder('3', 'second');

  assignField('1', 'value', primitive(updatedValue));
  record('mutateShared', 'Mutate the shared child', `first.child.value follows first → Holder #2 → Box #1 and changes value to ${updatedValue}. second.child and shared reach that same Box, so they observe the change too.`);

  constructBox('4', 'replacement', secondValue);
  assignField('2', 'child', reference('4'));
  record('replaceChild', 'Replace one reference field', 'Only Holder #2.child changes to point to Box #4. Holder #3.child still points to Box #1. Neither Box is copied or changed by this reference assignment.');

  assignField('4', 'value', primitive(replacementValue));
  record('mutateReplacement', 'Mutate the replacement child', `first.child.value changes Box #4 to ${replacementValue}. replacement observes this change; second.child still reaches Box #1 with value ${updatedValue}.`);

  assignField('3', 'child', reference(null));
  record('nullChild', 'Clear second.child', 'Holder #3 remains reachable through second, but its child field is null and its heap-to-heap arrow disappears. shared still reaches Box #1; first.child still reaches Box #4.');

  assignLocal('shared', reference(null));
  record('nullShared', 'The original child becomes unreachable', 'No local or object field now refers to Box #1. It is eligible for garbage collection but stays drawn because Java does not guarantee immediate collection.');

  assignLocal('replacement', reference(null));
  record('nullReplacement', 'The replacement remains reachable through a field', 'replacement is null, but first → Holder #2 → Box #4 remains a valid path. Heap objects can remain reachable through another object even without a direct local reference.');
  return finish();
}
