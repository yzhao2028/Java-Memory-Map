export type Value = { kind: 'primitive'; text: string } | { kind: 'reference'; id: string | null };
export type Variable = { name: string; value: Value };
export type Frame = { id: string; name: string; variables: Variable[] };
export type HeapObject = { id: string; type: string; fields: Variable[] };
export type Memory = { frames: Frame[]; heap: HeapObject[] };
export type Step = { line: number | null; title: string; detail: string; memory: Memory };

function createSource(initialValue: number, updatedValue: number): string[] {
  return [
    'class Box {',
    '    int value;',
    '    Box(int value) {',
    '        this.value = value;',
    '    }',
    '}',
    '',
    'class Demo {',
    '    static void update(Box target) {',
    `        target.value = ${updatedValue};`,
    '    }',
    '    public static void main(String[] args) {',
    `        Box first = new Box(${initialValue});`,
    '        Box second = first;',
    '        update(second);',
    '        first = null;',
    '    }',
    '}',
  ];
}

const primitive = (text: string): Value => ({ kind: 'primitive', text });
const reference = (id: string | null): Value => ({ kind: 'reference', id });
const copy = (memory: Memory): Memory => structuredClone(memory);

function createSteps(initialValue: number, updatedValue: number): Step[] {
  let memory: Memory = { frames: [], heap: [] };
  const steps: Step[] = [];
  function record(line: number | null, title: string, detail: string, change?: () => void) {
    change?.();
    steps.push({ line, title, detail, memory: copy(memory) });
  }
  function frame(id: string) {
    const result = memory.frames.find(item => item.id === id);
    if (!result) throw new Error(`Missing frame: ${id}`);
    return result;
  }

  record(null, 'Ready to run', 'Press Next to enter main.');
  record(12, 'Enter main', 'The main frame is placed on the stack. args points to an empty String array.', () => {
    memory.heap.push({ id: 'args', type: 'String[]', fields: [{ name: 'length', value: primitive('0') }] });
    memory.frames.push({ id: 'main', name: 'main(String[] args)', variables: [{ name: 'args', value: reference('args') }] });
  });
  record(13, 'Allocate a Box', 'Java creates a Box on the heap. Its int field initially has the default value 0.', () => {
    memory.heap.push({ id: 'box', type: 'Box', fields: [{ name: 'value', value: primitive('0') }] });
  });
  record(3, 'Enter the constructor', 'The constructor gets its own stack frame. this points to the new Box.', () => {
    memory.frames.push({ id: 'constructor', name: 'Box(int value)', variables: [
      { name: 'this', value: reference('box') }, { name: 'value', value: primitive(String(initialValue))},
    ] });
  });
  record(4, 'Set the field', 'The constructor copies its primitive parameter into the Box field.', () => {
    memory.heap.find(object => object.id === 'box')!.fields[0].value = primitive(String(initialValue));
  });
  record(13, 'Return to main', 'The constructor frame disappears and first receives the reference to the Box.', () => {
    memory.frames.pop();
    frame('main').variables.push({ name: 'first', value: reference('box') });
  });
  record(14, 'Copy the reference', 'second points to the same Box as first; no second Box is created.', () => {
    frame('main').variables.push({ name: 'second', value: reference('box') });
  });
  record(15, 'Call update', 'The argument reference is copied into the parameter target in a new stack frame.', () => {
    memory.frames.push({ id: 'update', name: 'update(Box target)', variables: [{ name: 'target', value: reference('box') }] });
  });
  record(
  10,
  'Mutate the shared Box',
  `target points to the same object, so both first and second now observe value ${updatedValue}.`,
  () => {
    memory.heap.find(object => object.id === 'box')!.fields[0].value =
      primitive(String(updatedValue));
  }
);
  record(15, 'Return from update', 'Only the update frame is removed. The Box remains reachable from main.', () => {
    memory.frames.pop();
  });
  record(16, 'Set first to null', 'first loses its reference; second still points to the Box.', () => {
    frame('main').variables.find(variable => variable.name === 'first')!.value = reference(null);
  });
  record(17, 'main returns', 'The main frame is gone. This teaching diagram clears all memory at program end.', () => {
    memory = { frames: [], heap: [] };
  });
  return steps;
}

export type Problem = {
  source: string[];
  steps: Step[];
};

export function generateProblem(): Problem {
  // Separate ranges guarantee that the field mutation changes its value.
  const initialValue = Math.floor(Math.random() * 9) + 1;
  const updatedValue = Math.floor(Math.random() * 90) + 10;

  // Generate the displayed code and execution trace from the same values.
  return {
    source: createSource(initialValue, updatedValue),
    steps: createSteps(initialValue, updatedValue),
  };
}