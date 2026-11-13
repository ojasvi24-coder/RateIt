import { describe, expect, it } from "vitest";
import { countDistinctSubstantive, normalizeForDistinct, whyInsubstantial } from "./reviewSubstance";

describe("whyInsubstantial", () => {
  it("accepts a concrete, firsthand observation", () => {
    expect(
      whyInsubstantial("The hinge on the left earcup cracked after about three months of tossing them in my gym bag."),
    ).toBeNull();
    expect(whyInsubstantial("Battery lasts about 9 hours of video playback and charges fully in under two hours.")).toBeNull();
    expect(whyInsubstantial("I have had it for several months and the connection has never dropped once.")).toBeNull();
  });

  it("rejects empty and very short text", () => {
    expect(whyInsubstantial("")).toBe("empty");
    expect(whyInsubstantial("   ")).toBe("empty");
    expect(whyInsubstantial(null)).toBe("empty");
    expect(whyInsubstantial("Works great, love it")).toBe("too_short");
  });

  it("rejects generic praise with no concrete detail", () => {
    expect(
      whyInsubstantial("Very good product and I would highly recommend it to everyone who is looking for one."),
    ).toBe("generic_praise");
  });

  it("rejects shipping-only reviews", () => {
    expect(
      whyInsubstantial("It arrived two days early and the seller packaged everything carefully in a nice box."),
    ).toBe("shipping_only");
  });

  it("rejects spam: contact details and promotion", () => {
    expect(whyInsubstantial("Great battery life on this one, contact me on whatsapp for a discount on bulk orders today.")).toBe("spam");
    expect(whyInsubstantial("Message the seller at deals@example.com for the battery pack discount on large orders.")).toBe("spam");
  });

  it("does not treat a pasted photo link or an app name as spam", () => {
    expect(
      whyInsubstantial(
        "The battery lasts about 12 hours on a charge and whatsapp calls sound clear on the speaker. https://m.media-amazon.com/images/I/61PfDZp8UzL._SY88.jpg",
      ),
    ).toBeNull();
  });

  it("rejects text with no concrete observation even when long enough", () => {
    expect(
      whyInsubstantial("It is a thing that I got for somebody and they said it was fine so that is that for now."),
    ).toBe("no_concrete_detail");
  });
});

describe("countDistinctSubstantive", () => {
  const a = "The battery lasts about 9 hours of video playback and charges fully in under two hours.";
  const b = "My left earcup cracked after three months of daily use in a gym bag, otherwise the fit is fine.";

  it("counts the same words once, ignoring case and punctuation", () => {
    expect(countDistinctSubstantive([{ text: a }, { text: a.toUpperCase() }, { text: `${a}!!` }])).toBe(1);
    expect(countDistinctSubstantive([{ text: a }, { text: b }])).toBe(2);
  });

  it("does not count insubstantial reviews", () => {
    expect(countDistinctSubstantive([{ text: a }, { text: "Great product" }, { text: "" }])).toBe(1);
  });
});

describe("normalizeForDistinct", () => {
  it("collapses case, punctuation and whitespace", () => {
    expect(normalizeForDistinct("  Hello,   WORLD!! ")).toBe("hello world");
  });
});
