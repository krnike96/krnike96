# Profile README Cards — Setup & Maintenance

Animated square-grid SVG cards for the `krnike96` GitHub profile README, styled with the portfolio safety orange palette (`#FF6A13` light / `#FF7A2E` dark).

## Local commands

```bash
npm run fetch    # Fetch live GitHub stats (requires GITHUB_TOKEN; skips cleanly without it)
npm run render   # Render all 32 SVGs (light + dark) and regenerate README.md
npm run build    # Run fetch, then render
npm run preview  # Start local preview server at http://127.0.0.1:4173
```

## Publish to GitHub

1. Create a **public** repository on GitHub named **`krnike96`** (same as your username). Do not initialize it with a README if pushing this repo directly.
2. Link and push:

```bash
git remote add origin https://github.com/krnike96/krnike96.git
git push -u origin main
```

3. Go to **Actions → Profile cards → Run workflow** (or wait for the scheduled daily run).
   - If pushing fails with a permission error, open **Settings → Actions → General → Workflow permissions**, select **Read and write permissions**, save, and re-run.
   - To include private contributions in your streak graph, enable **Private contributions** under **Contribution settings** on your GitHub profile page.
4. Once the workflow succeeds, the `Sample data` badge disappears automatically and live GitHub numbers populate the Stats, Languages, and Streak cards daily.

## Customizing later

Edit only `profile/config.json`, run `git pull` first if the daily Action has committed new card refreshes, then push. The workflow automatically re-renders and commits updated SVGs.
