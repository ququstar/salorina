import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewDock, ReviewSummaryCard } from "@/components/review-dock";

describe("ReviewDock & ReviewSummaryCard", () => {
	const input = {
		title: "Linear Algebra",
		cards: [
			{ id: "c1", front: "Trace of AB vs BA?", back: "tr(AB) = tr(BA)", mistakeHint: "Only for compatible shapes" },
			{ id: "c2", front: "Symmetric matrix eigenvalues?", back: "Always real" },
		],
	};

	it("renders front face without leaking back face before flip, and shows progress", () => {
		const html = renderToStaticMarkup(
			createElement(ReviewDock, {
				callId: "rd-1",
				input,
				expanded: true,
				onExpand: () => {},
				onSubmitSummary: () => {},
			}),
		);
		assert.ok(html.includes('data-testid="review-card-front"'));
		assert.ok(html.includes("Trace of AB vs BA?"));
		assert.ok(html.includes("1 / 2"));
		assert.ok(!html.includes('data-testid="review-card-back"'), "back face stays hidden before flip");
		assert.ok(html.includes('data-testid="review-flip"'));
	});

	it("keeps expanded form mounted when collapsed via hidden attribute", () => {
		const html = renderToStaticMarkup(
			createElement(ReviewDock, {
				callId: "rd-1",
				input,
				expanded: false,
				onExpand: () => {},
				onSubmitSummary: () => {},
			}),
		);
		assert.ok(html.includes('data-testid="review-dock-bar"'));
		assert.ok(html.includes("hidden="));
	});

	it("renders ReviewSummaryCard with condensed rating counts", () => {
		const html = renderToStaticMarkup(
			createElement(ReviewSummaryCard, {
				submission: {
					toolCallId: "rd-1",
					title: "Linear Algebra",
					results: [
						{ id: "c1", front: "Trace of AB vs BA?", back: "tr(AB)=tr(BA)", rating: "solid", ms: 3400 },
						{ id: "c2", front: "Symmetric eigenvalues?", back: "Always real", rating: "forgot", ms: 7200 },
					],
				},
			}),
		);
		assert.ok(html.includes('data-testid="review-summary-card"'));
		assert.ok(html.includes("Linear Algebra"));
		assert.ok(html.includes("3.4s"));
		assert.ok(html.includes("7.2s"));
	});
});
