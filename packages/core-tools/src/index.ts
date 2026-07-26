export { readFileTool } from './read-file';
export { searchFilesTool } from './search-files';
export { runTerminalTool } from './run-terminal';
export { writeFileTool } from './write-file';

import { readFileTool } from './read-file';
import { searchFilesTool } from './search-files';
import { runTerminalTool } from './run-terminal';
import { writeFileTool } from './write-file';

export const allTools = [
    readFileTool,
    searchFilesTool,
    runTerminalTool,
    writeFileTool
];
