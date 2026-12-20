import { describe, expect, test } from "vite-plus/test";
import { checkRadar } from "../../src/index.ts";

const articles = [
  {
    url: "https://news.example/port",
    text: "Dockers at Yantian walked out on Monday.\nShips wait.",
  },
  { url: "https://news.example/film", text: "Star Wars film tops box office." },
];
const alert = {
  article: 1,
  event: "port strike",
  place: "Yantian",
  quote: "Dockers at Yantian walked out on Monday.",
};

describe("checkRadar", () => {
  test("keeps an alert that quotes its article, with the article's url", () => {
    expect(checkRadar({ alerts: [alert] }, articles)).toEqual([
      {
        event: "port strike",
        place: "Yantian",
        quote: alert.quote,
        url: "https://news.example/port",
      },
    ]);
  });

  test("drops a made-up quote, a quote from another article and an article that does not exist", () => {
    const alerts = [
      { ...alert, quote: "All ports in China are closed." },
      { ...alert, article: 2 },
      { ...alert, article: 0 },
      { ...alert, article: 9 },
    ];
    expect(checkRadar({ alerts }, articles)).toEqual([]);
  });

  test("one alert per article", () => {
    const again = { ...alert, event: "delays", quote: "Ships wait." };
    expect(checkRadar({ alerts: [alert, again] }, articles)).toHaveLength(1);
  });
});
