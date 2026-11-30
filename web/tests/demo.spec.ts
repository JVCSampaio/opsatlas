import { expect, test } from "@playwright/test";

interface Case {
  id: string;
  question: string;
  station?: string;
  expected_source?: string | null;
  expected_emergency?: string;
}

test("a demo do navegador dá o mesmo resultado que a API no conjunto de avaliação", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("POP-FOR-001")).toBeVisible();
  const results = await page.evaluate(async () => {
    const data = await fetch("demo/data.json").then((r) => r.json());
    const engine = (window as unknown as Record<string, any>)["opsatlasDemo"];
    const rows = [];
    for (const c of data.evaluation.cases as Case[]) {
      const found = await engine.retrieve(c.question, c.station ?? "");
      const card = engine.matchEmergency(c.question);
      const source = found.length ? found[0].source : null;
      const sourceOk =
        !("expected_source" in c) || source === c.expected_source;
      const cardOk = (card?.id ?? undefined) === c.expected_emergency;
      rows.push({
        id: c.id,
        source,
        card: card?.id ?? null,
        passed: sourceOk && cardOk,
      });
    }
    return rows;
  });
  expect(results.filter((r) => !r.passed)).toEqual([]);
  expect(results).toHaveLength(30);
});

test("demo: pergunta, passos e contribuição ficam só neste navegador", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Forno", exact: true }).click();
  await page.locator(".chip", { hasText: "A esteira do forno parou" }).click();
  await expect(
    page.getByRole("article", { name: /POP-FOR-002/ }),
  ).toBeVisible();
  await expect(page.getByText("Demonstração no navegador")).toBeVisible();
  await page.getByRole("button", { name: /Painel/ }).click();
  await expect(
    page.getByText(/perguntas simuladas para a demonstração/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Emergência" }).click();
  await page.getByRole("button", { name: "Fogo ou fumaça" }).click();
  await expect(
    page.getByRole("alert", { name: /Fogo ou fumaça/ }),
  ).toBeVisible();
});
