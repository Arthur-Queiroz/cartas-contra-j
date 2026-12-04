import { test, expect } from '@playwright/test';

test.describe('Cartas Contra J — E2E', () => {
  test('full 3-player game flow: create public room, search, join, play round with 3D flip and score', async ({
    browser,
  }) => {
    const ctx1 = await browser.newContext();
    const ctx2 = await browser.newContext();
    const ctx3 = await browser.newContext();

    const p1 = await ctx1.newPage();
    const p2 = await ctx2.newPage();
    const p3 = await ctx3.newPage();

    try {
      // Player 1 creates a public room
      await p1.goto('/');
      await p1.getByTestId('nickname-input').fill('ArthurHost');
      await p1.getByTestId('room-name-input').fill('Mesa Teste E2E');
      await p1.getByTestId('create-room-submit').click();

      await expect(p1).toHaveURL(/\/sala\/[A-Z0-9]{6}$/);
      const roomUrl = p1.url();
      const roomCode = roomUrl.split('/').pop()!;

      // Player 2 finds the room via public rooms search
      await p2.goto('/');
      await p2.getByTestId('nickname-input').fill('BiaPlayer');
      await p2.getByTestId('search-rooms-input').fill('Mesa Teste E2E');
      await expect(p2.getByTestId(`join-room-${roomCode}`)).toBeVisible({ timeout: 10_000 });
      await p2.getByTestId(`join-room-${roomCode}`).click();
      await expect(p2).toHaveURL(new RegExp(`/sala/${roomCode}$`));

      // Player 3 joins via direct invite link
      await p3.goto(`/sala/${roomCode}`);
      await p3.getByTestId('direct-join-nickname').fill('CarlosPlayer');
      await p3.getByTestId('direct-join-submit').click();

      // Verify all 3 players are visible in lobby
      await expect(p1.getByTestId('lobby-players')).toContainText('ArthurHost');
      await expect(p1.getByTestId('lobby-players')).toContainText('BiaPlayer');
      await expect(p1.getByTestId('lobby-players')).toContainText('CarlosPlayer');

      // Host selects an additional deck (Tarefas & Tugas) and starts game
      await p1.getByTestId('deck-option-tarefas-tugas').click();
      await p1.getByTestId('start-game-btn').click();

      // All players see the black card
      await expect(p1.getByTestId('black-card')).toBeVisible();
      await expect(p2.getByTestId('black-card')).toBeVisible();
      await expect(p3.getByTestId('black-card')).toBeVisible();

      // Identify who is Czar and who are non-Czar players
      const pages = [p1, p2, p3];
      let czarPage = p1;
      const nonCzarPages: typeof pages = [];

      for (const page of pages) {
        const isCzar = await page
          .getByText('Você é o Czar desta rodada!')
          .isVisible()
          .catch(() => false);
        if (isCzar) {
          czarPage = page;
        } else {
          nonCzarPages.push(page);
        }
      }

      expect(nonCzarPages.length).toBe(2);

      // Determine how many cards to pick from the black card footer ("PICK N")
      const pickText = await czarPage.getByTestId('black-card').innerText();
      const pickMatch = pickText.match(/PICK\s+(\d+)/);
      const pickCount = pickMatch ? Number(pickMatch[1]) : 1;

      // Non-Czar players select cards and submit
      for (const page of nonCzarPages) {
        const regularCards = page.getByTestId('hand-card');
        for (let i = 0; i < pickCount; i++) {
          await regularCards.nth(i).click();
        }
        await page.getByTestId('submit-cards-btn').click();
      }

      // Judging phase: Czar sees 2 unrevealed cards, flips them 3D, and picks a winner
      await expect(czarPage.getByTestId('submission-card')).toHaveCount(2);

      // Send a live reaction
      await nonCzarPages[0].getByTestId('react-😂').click();

      // Czar clicks each card to flip 3D
      const cards = czarPage.getByTestId('submission-card');
      await cards.nth(0).click();
      await cards.nth(1).click();

      // Czar picks first revealed submission as winner
      await czarPage.getByTestId('pick-winner-btn').first().click();

      // Round end banner appears with point awarded
      await expect(czarPage.getByText(/marcou 1 ponto!/)).toBeVisible();
    } finally {
      await ctx1.close().catch(() => {});
      await ctx2.close().catch(() => {});
      await ctx3.close().catch(() => {});
    }
  });

  test('private room with password rejects wrong password and accepts right password', async ({
    browser,
  }) => {
    const ctxHost = await browser.newContext();
    const ctxGuest = await browser.newContext();
    const host = await ctxHost.newPage();
    const guest = await ctxGuest.newPage();

    try {
      await host.goto('/');
      await host.getByTestId('nickname-input').fill('HostPrivado');
      await host.getByTestId('room-name-input').fill('Sala Secreta');
      await host.getByTestId('room-private-btn').click();
      await host.getByTestId('room-password-input').fill('segredo123');
      await host.getByTestId('create-room-submit').click();

      await expect(host).toHaveURL(/\/sala\/[A-Z0-9]{6}$/);
      const roomCode = host.url().split('/').pop()!;

      // Guest opens direct link, tries wrong password
      await guest.goto(`/sala/${roomCode}`);
      await guest.getByTestId('direct-join-nickname').fill('Convidado');
      await guest.getByTestId('direct-join-password').fill('errada');
      await guest.getByTestId('direct-join-submit').click();
      await expect(guest.getByText(/Senha incorreta/)).toBeVisible();

      // Guest enters correct password
      await guest.getByTestId('direct-join-password').fill('segredo123');
      await guest.getByTestId('direct-join-submit').click();
      await expect(guest.getByTestId('lobby-players')).toContainText('Convidado');
    } finally {
      await ctxHost.close();
      await ctxGuest.close();
    }
  });

  test('admin can login, create custom deck with cards, and deck appears in room lobby', async ({
    page,
  }) => {
    const uniqueDeckName = `Baralho Custom ${Date.now().toString().slice(-4)}`;

    await page.goto('/admin');
    await page.getByTestId('admin-username').fill('admin');
    await page.getByTestId('admin-password').fill('e2e-password');
    await page.getByTestId('admin-login-submit').click();

    await expect(page.getByText('Gerenciador de Baralhos')).toBeVisible();

    // Create custom deck
    await page.getByTestId('new-deck-btn').click();
    await page.getByTestId('new-deck-name').fill(uniqueDeckName);
    await page.getByTestId('new-deck-desc').fill('Baralho criado no teste E2E');
    await page.getByTestId('new-deck-submit').click();

    await expect(page.getByRole('heading', { name: uniqueDeckName })).toBeVisible();

    // Add 1 black card and 1 white card
    await page.getByTestId('card-type-black').click();
    await page.getByTestId('new-card-text').fill('O teste E2E provou que ___.');
    await page.getByTestId('add-card-submit').click();

    await page.getByTestId('card-type-white').click();
    await page.getByTestId('new-card-text').fill('Playwright passando de primeira.');
    await page.getByTestId('add-card-submit').click();

    await expect(page.getByText('Playwright passando de primeira.')).toBeVisible();

    // Add and delete a temporary card to verify DELETE works cleanly
    await page.getByTestId('card-type-white').click();
    await page.getByTestId('new-card-text').fill('Carta temporaria para apagar');
    await page.getByTestId('add-card-submit').click();
    await expect(page.getByText('Carta temporaria para apagar')).toBeVisible();
    await page
      .locator('div', { hasText: /^Carta temporaria para apagar$/ })
      .getByTitle('Remover carta')
      .click();
    await expect(page.getByText('Carta temporaria para apagar')).toHaveCount(0);

    // Create a room and verify the new custom deck is selectable in lobby
    await page.goto('/');
    await page.getByTestId('nickname-input').fill('TesterAdmin');
    await page.getByTestId('create-room-submit').click();
    await expect(page.getByTestId('deck-selector')).toContainText(uniqueDeckName);
  });
});
