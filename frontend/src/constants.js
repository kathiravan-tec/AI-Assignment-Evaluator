// constants.js

export const LANG_META = {
  python: {
    name: "Python",
    template: `# Write your solution here\n\n\ndef main():\n    pass\n\n\nif __name__ == "__main__":\n    main()\n`,
  },
  c: {
    name: "C",
    template: `#include <stdio.h>\n\nint main(void) {\n    // Write your solution here\n\n    return 0;\n}\n`,
  },
  cpp: {
    name: "C++",
    template: `#include <bits/stdc++.h>\nusing namespace std;\n\nint main() {\n    // Write your solution here\n\n    return 0;\n}\n`,
  },
  java: {
    name: "Java",
    template: `import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        // Write your solution here\n    }\n}\n`,
  },
  javascript: {
    name: "JavaScript",
    template: `const fs = require('fs');\n\nfunction main() {\n    const input = fs.readFileSync(0, 'utf8').trim();\n    // Write your solution here\n}\n\nmain();\n`,
  },
};

export const RUBRIC_TOTAL_TARGET = 10;

export const DEFAULT_RUBRICS = [
  ["Correctness", "Functional correctness based on automated test cases.", 4],
  ["Code Quality", "Structure, maintainability and sensible organization.", 2],
  ["Readability", "Naming, formatting and understandable logic.", 1],
  ["Efficiency", "Reasonable time and space complexity.", 2],
  ["Programming Practices", "Good practices, safe input handling and useful comments.", 1],
].map(([name, description, marks]) => ({ name, description, marks }));
