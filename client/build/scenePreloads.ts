import ts from "typescript";
import type { OutputBundle } from "rolldown";

function dynamicImports(node: ts.Node): ts.CallExpression[] {
  const imports: ts.CallExpression[] = [];
  const visit = (child: ts.Node) => {
    if (ts.isCallExpression(child) && child.expression.kind === ts.SyntaxKind.ImportKeyword) imports.push(child);
    ts.forEachChild(child, visit);
  };
  visit(node);
  return imports;
}

export function validateSceneImportBoundary(appSource: string, loaderSource: string, resolvedIds: readonly string[]) {
  const source = ts.createSourceFile("App.tsx", appSource, ts.ScriptTarget.Latest);
  const declarations = source.statements.flatMap((statement): ts.Node[] => ts.isVariableStatement(statement)
    ? [...statement.declarationList.declarations] : [statement]);
  for (const name of ["prepareScene", "loadScene"]) {
    const declaration = declarations.find((node) => (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node))
      && node.name && ts.isIdentifier(node.name) && node.name.text === name);
    if (!declaration || dynamicImports(declaration).length) {
      throw new Error(`Declare dynamic imports for ${name} in hardware/sceneImports.ts.`);
    }
  }

  const loader = ts.createSourceFile("sceneImports.ts", loaderSource, ts.ScriptTarget.Latest);
  const specifiers = new Set(dynamicImports(loader).map((call) => {
    const target = call.arguments[0];
    if (!target || !ts.isStringLiteral(target)) throw new Error("Scene preloads require literal dynamic imports.");
    return target.text;
  }));
  if (!specifiers.size || specifiers.size !== new Set(resolvedIds).size) {
    throw new Error("Not all dynamic scene imports were resolved in the production build.");
  }
}

export function sceneRuntimeChunks(bundle: OutputBundle, loaderId: string, resolvedIds: readonly string[]) {
  const entry = Object.values(bundle).find((chunk) => chunk.type === "chunk" && chunk.moduleIds.includes(loaderId));
  if (entry?.type !== "chunk" || !entry.isEntry) throw new Error("Missing the scene import module in the browser entry.");
  return resolvedIds.map((id) => {
    const chunk = entry.dynamicImports.find((file) => {
      const candidate = bundle[file];
      return candidate?.type === "chunk" && (candidate.facadeModuleId === id || candidate.moduleIds.includes(id));
    });
    if (!chunk) throw new Error(`Missing the emitted dynamic scene chunk for ${id}.`);
    return chunk;
  });
}
