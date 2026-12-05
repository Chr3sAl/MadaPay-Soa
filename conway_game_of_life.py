"""
Interactive Conway's Game of Life using Pygame.

Controls:
- Left mouse click: Toggle a cell between alive/dead
- Spacebar: Start/Pause simulation
- R key: Reset grid
- Esc or window close button: Quit
"""

from __future__ import annotations

import sys
from dataclasses import dataclass

import pygame


@dataclass
class Settings:
    """Configuration values for the game."""

    rows: int = 30
    cols: int = 30
    cell_size: int = 20
    fps: int = 12

    @property
    def width(self) -> int:
        return self.cols * self.cell_size

    @property
    def height(self) -> int:
        return self.rows * self.cell_size


class Grid:
    """Stores cell states and applies Conway's Game of Life rules."""

    def __init__(self, rows: int, cols: int) -> None:
        self.rows = rows
        self.cols = cols
        self.cells = [[0 for _ in range(cols)] for _ in range(rows)]

    def reset(self) -> None:
        """Clear the grid to all dead cells."""
        for row in range(self.rows):
            for col in range(self.cols):
                self.cells[row][col] = 0

    def toggle_cell(self, row: int, col: int) -> None:
        """Flip a single cell between alive (1) and dead (0)."""
        if 0 <= row < self.rows and 0 <= col < self.cols:
            self.cells[row][col] = 1 - self.cells[row][col]

    def _live_neighbor_count(self, row: int, col: int) -> int:
        """Count how many neighboring cells are alive."""
        count = 0
        for d_row in (-1, 0, 1):
            for d_col in (-1, 0, 1):
                if d_row == 0 and d_col == 0:
                    continue

                n_row = row + d_row
                n_col = col + d_col
                if 0 <= n_row < self.rows and 0 <= n_col < self.cols:
                    count += self.cells[n_row][n_col]
        return count

    def next_generation(self) -> None:
        """Advance the grid by one step using Conway's rules."""
        next_cells = [[0 for _ in range(self.cols)] for _ in range(self.rows)]

        for row in range(self.rows):
            for col in range(self.cols):
                live_neighbors = self._live_neighbor_count(row, col)
                is_alive = self.cells[row][col] == 1

                if is_alive and live_neighbors < 2:
                    next_cells[row][col] = 0
                elif is_alive and live_neighbors in (2, 3):
                    next_cells[row][col] = 1
                elif is_alive and live_neighbors > 3:
                    next_cells[row][col] = 0
                elif not is_alive and live_neighbors == 3:
                    next_cells[row][col] = 1
                else:
                    next_cells[row][col] = self.cells[row][col]

        self.cells = next_cells


class Game:
    """Main game class: handles UI, input, and simulation loop."""

    BG_COLOR = (0, 0, 0)
    CELL_ALIVE_COLOR = (255, 255, 255)
    GRID_LINE_COLOR = (40, 40, 40)

    def __init__(self, settings: Settings) -> None:
        pygame.init()
        pygame.display.set_caption("Conway's Game of Life")

        self.settings = settings
        self.screen = pygame.display.set_mode((settings.width, settings.height))
        self.clock = pygame.time.Clock()
        self.grid = Grid(settings.rows, settings.cols)
        self.running = False

    def _handle_events(self) -> bool:
        """Process input events. Returns False when user wants to quit."""
        for event in pygame.event.get():
            if event.type == pygame.QUIT:
                return False

            if event.type == pygame.KEYDOWN:
                if event.key == pygame.K_ESCAPE:
                    return False
                if event.key == pygame.K_SPACE:
                    self.running = not self.running
                if event.key == pygame.K_r:
                    self.grid.reset()
                    self.running = False

            if event.type == pygame.MOUSEBUTTONDOWN and event.button == 1:
                mouse_x, mouse_y = pygame.mouse.get_pos()
                col = mouse_x // self.settings.cell_size
                row = mouse_y // self.settings.cell_size
                self.grid.toggle_cell(row, col)

        return True

    def _update(self) -> None:
        """Update simulation state while running."""
        if self.running:
            self.grid.next_generation()

    def _draw(self) -> None:
        """Draw the cells and grid lines."""
        self.screen.fill(self.BG_COLOR)

        for row in range(self.settings.rows):
            for col in range(self.settings.cols):
                x = col * self.settings.cell_size
                y = row * self.settings.cell_size

                if self.grid.cells[row][col] == 1:
                    rect = pygame.Rect(x, y, self.settings.cell_size, self.settings.cell_size)
                    pygame.draw.rect(self.screen, self.CELL_ALIVE_COLOR, rect)

                # Draw thin grid line around every cell
                outline = pygame.Rect(x, y, self.settings.cell_size, self.settings.cell_size)
                pygame.draw.rect(self.screen, self.GRID_LINE_COLOR, outline, 1)

        pygame.display.flip()

    def run(self) -> None:
        """Main game loop."""
        while True:
            if not self._handle_events():
                break
            self._update()
            self._draw()
            self.clock.tick(self.settings.fps)

        pygame.quit()
        sys.exit(0)


if __name__ == "__main__":
    config = Settings(rows=30, cols=30, cell_size=20, fps=12)
    Game(config).run()
