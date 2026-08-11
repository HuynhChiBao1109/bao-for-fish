import Phaser from "phaser";
import { useGameStore } from "../stores/gameStore";

type Plot = {
  x: number;
  y: number;
  occupied: boolean;
  plant?: Phaser.GameObjects.Container;
  stage: number;
};

class GardenScene extends Phaser.Scene {
  private plots: Plot[] = [];

  constructor() {
    super("GardenScene");
  }

  create() {
    const { width, height } =
      this.scale;

    this.cameras.main.setBackgroundColor(
      "#c9ecff",
    );

    this.add.rectangle(
      width / 2,
      height / 2,
      width,
      height,
      0xc9ecff,
    );

    this.add.circle(
      width - 90,
      75,
      42,
      0xffe7a3,
      0.95,
    );

    this.add.circle(
      width - 90,
      75,
      58,
      0xffe7a3,
      0.12,
    );

    this.makeCloud(110, 80, 1.1);

    this.makeCloud(
      width - 250,
      150,
      0.8,
    );

    this.makeCloud(
      width / 2,
      65,
      0.55,
    );

    const island =
      this.add.graphics();

    island.fillStyle(
      0x8f63c7,
      1,
    );

    island.beginPath();

    island.moveTo(
      width * 0.18,
      height * 0.55,
    );

    island.lineTo(
      width * 0.82,
      height * 0.55,
    );

    island.lineTo(
      width * 0.70,
      height * 0.83,
    );

    island.lineTo(
      width * 0.52,
      height * 0.92,
    );

    island.lineTo(
      width * 0.31,
      height * 0.83,
    );

    island.closePath();

    island.fillPath();

    island.fillStyle(
      0x79c96b,
      1,
    );

    island.beginPath();

    island.ellipse(
      width * 0.50,
      height * 0.53,
      width * 0.62,
      height * 0.29,
    );

    island.fillPath();

    island.fillStyle(
      0x6bc7e9,
      1,
    );

    island.beginPath();

    island.ellipse(
      width * 0.68,
      height * 0.54,
      95,
      42,
    );

    island.fillPath();

    this.createPlots(
      width,
      height,
    );

    this.add.text(
      width / 2,
      26,
      "☁️ SKY ISLAND #1024",
      {
        fontFamily:
          "Inter, Arial",
        fontSize: "18px",
        color: "#4b356d",
        fontStyle: "700",
      },
    ).setOrigin(0.5);

    this.add.text(
      width / 2,
      49,
      "Click a grown plant to harvest",
      {
        fontFamily:
          "Inter, Arial",
        fontSize: "12px",
        color: "#735f8e",
      },
    ).setOrigin(0.5);
  }

  private createPlots(
    width: number,
    height: number,
  ) {
    const positions = [
      [
        width * 0.32,
        height * 0.52,
      ],
      [
        width * 0.45,
        height * 0.48,
      ],
      [
        width * 0.57,
        height * 0.52,
      ],
      [
        width * 0.40,
        height * 0.63,
      ],
      [
        width * 0.54,
        height * 0.65,
      ],
      [
        width * 0.64,
        height * 0.62,
      ],
    ];

    positions.forEach(
      ([x, y], index) => {
        const soil =
          this.add.ellipse(
            x,
            y,
            76,
            35,
            0x8b5e3c,
          );

        soil.setStrokeStyle(
          3,
          0x70462f,
        );

        const plot: Plot = {
          x,
          y,
          occupied: index < 4,
          stage:
            index < 2
              ? 3
              : index < 4
                ? 2
                : 0,
        };

        this.plots.push(plot);

        if (plot.occupied) {
          plot.plant =
            this.createPlant(plot);
        }

        soil.setInteractive({
          useHandCursor: true,
        });

        soil.on(
          "pointerdown",
          () =>
            this.onPlotClick(plot),
        );
      },
    );
  }

  private createPlant(
    plot: Plot,
  ) {
    const container =
      this.add.container(
        plot.x,
        plot.y - 24,
      );

    const stem =
      this.add.rectangle(
        0,
        12,
        7,
        45,
        0x3d8b4a,
      );

    const leaf1 =
      this.add
        .ellipse(
          -16,
          4,
          31,
          16,
          0x49a85b,
        )
        .setAngle(-25);

    const leaf2 =
      this.add
        .ellipse(
          16,
          -1,
          31,
          16,
          0x49a85b,
        )
        .setAngle(25);

    container.add([
      stem,
      leaf1,
      leaf2,
    ]);

    if (plot.stage >= 2) {
      const flower =
        this.add.circle(
          0,
          -23,
          plot.stage === 3
            ? 15
            : 10,
          plot.stage === 3
            ? 0xff88bb
            : 0xffd36a,
        );

      container.add(
        flower,
      );

      if (plot.stage === 3) {
        container.setSize(
          50,
          80,
        );

        container.setInteractive({
          useHandCursor: true,
        });

        container.on(
          "pointerdown",
          () =>
            this.harvest(plot),
        );
      }
    }

    return container;
  }

  private onPlotClick(
    plot: Plot,
  ) {
    if (!plot.occupied) {
      const item =
        useGameStore.getState()
          .selectedItem;

      const selected =
        useGameStore
          .getState()
          .items.find(
            (x) =>
              x.id === item,
          );

      if (
        !selected ||
        selected.quantity <= 0
      ) {
        this.toast(
          "No seeds available",
        );

        return;
      }

      useGameStore
        .getState()
        .useItem(
          selected.id,
        );

      plot.occupied = true;
      plot.stage = 1;

      plot.plant =
        this.createPlant(plot);

      this.toast(
        `Planted ${selected.name}`,
      );

      return;
    }

    if (plot.stage < 3) {
      plot.stage += 1;

      plot.plant?.destroy();

      plot.plant =
        this.createPlant(plot);

      this.toast(
        "Your plant grew!",
      );
    }
  }

  private harvest(
    plot: Plot,
  ) {
    plot.plant?.destroy();

    plot.plant = undefined;

    plot.occupied = false;

    plot.stage = 0;

    useGameStore
      .getState()
      .addCoins(35);

    this.toast(
      "+35 coins harvested!",
    );
  }

  private toast(
    message: string,
  ) {
    const { width, height } =
      this.scale;

    const text =
      this.add.text(
        width / 2,
        height - 30,
        message,
        {
          fontFamily:
            "Inter, Arial",
          fontSize: "14px",
          color: "#ffffff",
          backgroundColor:
            "#4b356d",
          padding: {
            x: 14,
            y: 9,
          },
        },
      ).setOrigin(0.5);

    this.tweens.add({
      targets: text,
      y: height - 65,
      alpha: 0,
      duration: 1300,
      onComplete: () =>
        text.destroy(),
    });
  }

  private makeCloud(
    x: number,
    y: number,
    scale: number,
  ) {
    this.add.ellipse(
      x,
      y,
      120 * scale,
      40 * scale,
      0xffffff,
      0.72,
    );

    this.add.circle(
      x - 35 * scale,
      y - 9 * scale,
      25 * scale,
      0xffffff,
      0.72,
    );

    this.add.circle(
      x,
      y - 18 * scale,
      34 * scale,
      0xffffff,
      0.72,
    );

    this.add.circle(
      x + 35 * scale,
      y - 7 * scale,
      27 * scale,
      0xffffff,
      0.72,
    );
  }
}

export function createGame(
  parent: HTMLElement,
) {
  return new Phaser.Game({
    type: Phaser.AUTO,

    parent,

    width: 900,

    height: 620,

    backgroundColor:
      "#c9ecff",

    scale: {
      mode: Phaser.Scale.FIT,

      autoCenter:
        Phaser.Scale.CENTER_BOTH,

      width: 900,

      height: 620,
    },

    render: {
      antialias: true,
    },

    scene: [GardenScene],
  });
}