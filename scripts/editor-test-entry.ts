import tutorialJson from '../src/content/maps/tutorial.json';
import { parseLevelConfig } from '../src/content/loadLevel';
import { EditorScreen as EditorScreenView } from '../src/editor/EditorScreen';
export function EditorScreen(props: Parameters<typeof EditorScreenView>[0]) {
  return EditorScreenView({ ...props, initialLevel: parseLevelConfig(tutorialJson) });
}
export { EditorCanvas } from '../src/editor/EditorCanvas';
export { createHookHost } from './editor-test-hooks.mjs';
