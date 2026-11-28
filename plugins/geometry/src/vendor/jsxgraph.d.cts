/** The vendored JSXGraph UMD build: exporting the global object it creates. */
declare const JXG: {
	JSXGraph: {
		initBoard(container: unknown, attributes: Record<string, unknown>): {
			create(kind: string, parents: unknown[], attributes?: Record<string, unknown>): unknown;
		};
		freeBoard(board: unknown): void;
	};
};
export default JXG;
