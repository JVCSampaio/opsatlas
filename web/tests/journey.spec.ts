import { expect, test } from "@playwright/test";

const SHOTS = "../docs/screenshots";

test.use({ viewport: { width: 1280, height: 800 } });

test("operador: estação, passos do POP, emergência e pergunta sem POP", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("POP-FOR-001")).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/01-linha.png` });

  await page.getByRole("button", { name: "Forno", exact: true }).click();
  await page.locator(".chip", { hasText: "Pão saindo claro demais" }).click();
  const pop = page.getByRole("article", { name: /POP-FOR-001/ });
  await expect(
    pop.getByRole("heading", { name: "Cor do pão fora do padrão" }),
  ).toBeVisible();
  await expect(pop.getByText("Revisão 3")).toBeVisible();
  await expect(pop.getByText("Luva térmica")).toBeVisible();
  const first = pop.locator(".step").first();
  await first.click();
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(pop.getByText("1 de 5 feitos")).toBeVisible();
  await page.screenshot({
    path: `${SHOTS}/02-passos-do-pop.png`,
    fullPage: true,
  });

  const ask = page.getByLabel("Pergunta", { exact: true });
  await ask.fill("o colega prensou a mão na divisora");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  const card = page.getByRole("alert", { name: /Pessoa ferida ou presa/ });
  await expect(card).toBeVisible();
  await expect(
    card.getByText("Aperte a parada de emergência da máquina."),
  ).toBeVisible();
  await expect(
    page.getByRole("article", { name: /POP-GER-001/ }),
  ).toBeVisible();
  await expect(page.getByText("Também pode ajudar")).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/03-emergencia.png`, fullPage: true });

  await ask.fill("qual é o horário do refeitório?");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: /Não achei isso nos POPs/ }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Registrar ocorrência" }).click();
  await expect(
    page.getByRole("textbox", { name: "O que aconteceu" }),
  ).toHaveValue(/refeitório/);
  await page.getByRole("button", { name: "Registrar ocorrência" }).click();
  await expect(
    page.getByRole("heading", { name: "Ocorrência registrada" }),
  ).toBeVisible();
});

test("líder aprova uma dica e ela passa a responder", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("button", { name: /Registrar/ })
    .first()
    .click();
  await page.getByRole("button", { name: /Dica/ }).click();
  await page.getByRole("button", { name: "Embalagem", exact: true }).click();
  await page
    .getByRole("textbox", { name: /O que você faz/ })
    .fill(
      "Quando a bobina de filme acaba, troque pelo carretel reserva da prateleira azul.",
    );
  await page.getByRole("button", { name: "Enviar para o líder" }).click();
  await expect(
    page.getByRole("heading", { name: "Dica enviada para o líder" }),
  ).toBeVisible();

  await page.getByRole("button", { name: /Revisar/ }).click();
  await page.getByLabel("Quem está revisando").fill("Carla, líder do turno B");
  const item = page.locator(".item", { hasText: "carretel reserva" });
  await page.screenshot({
    path: `${SHOTS}/05-revisao-do-lider.png`,
    fullPage: true,
  });
  await item.getByRole("button", { name: "Aprovar" }).click();
  await expect(
    page.getByText(/Aprovada por Carla, líder do turno B/),
  ).toBeVisible();

  await page.getByRole("button", { name: /Linha/ }).click();
  await page
    .getByLabel("Pergunta", { exact: true })
    .fill("acabou a bobina de filme, onde está o carretel reserva?");
  await page.getByRole("button", { name: "Buscar", exact: true }).click();
  await expect(page.getByText("Dica aprovada")).toBeVisible();
  await expect(page.getByText(/Aprovado por Carla/)).toBeVisible();
});

test("gestor: painel com lacunas e o mapa da linha", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Painel/ }).click();
  await expect(page.getByText("Respondidas com POP")).toBeVisible();
  await expect(
    page.getByText(/perguntas simuladas para a demonstração/),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "POPs que faltam escrever" }),
  ).toBeVisible();
  await expect(
    page.getByText("Qual a validade do fermento depois de aberto?"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Ver como tabela" }).click();
  await expect(page.locator("table.data tbody tr").first()).toBeVisible();
  await page.getByRole("button", { name: "Esconder tabela" }).click();
  await page.screenshot({
    path: `${SHOTS}/04-painel-do-gestor.png`,
    fullPage: true,
  });
});

for (const [name, width, height] of [
  ["tablet-em-pe", 800, 1280],
  ["celular", 390, 844],
] as const) {
  test(`sem rolagem lateral: ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.getByRole("button", { name: "Embalagem", exact: true }).click();
    await page
      .locator(".chip", { hasText: "Teste do detector de metais" })
      .click();
    await expect(
      page.getByRole("article", { name: /POP-EMB-001/ }),
    ).toBeVisible();
    for (const view of [/Linha/, /Registrar/, /Revisar/, /Painel/]) {
      await page.getByRole("button", { name: view }).first().click();
      await expect
        .poll(() =>
          page.evaluate(
            () => document.documentElement.scrollWidth <= innerWidth,
          ),
        )
        .toBe(true);
    }
    await page.getByRole("button", { name: /Linha/ }).click();
    await page.screenshot({ path: `${SHOTS}/06-${name}.png`, fullPage: true });
  });
}
