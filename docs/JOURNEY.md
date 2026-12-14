# You don’t have to catch the magnifying glass

*By Thanmay BD · BriefReady · CodeAstra India 2026*

In the third scene of [the tour](https://briefready-finals.pages.dev/?intro=1), a magnifying glass moves across a sentence. Try to grab it on a phone and you’ll discover something I love about this build.

You can miss.

Touch the word you want to read. The glass comes to your finger. Drag it, let go, and it stays where you left it.

![Scene three of the BriefReady tour, with the lens pulled over the word “quickly”](briefready-lens.png)

I wanted that glass to be interactive. Somewhere in the process of making it work, we answered a much better question. Why should somebody have to chase a moving object just to read a word?

I could show you hundreds of commits. I’d start with [those few lines](../src/intro/tour.ts#L1027-L1061).

## Two things I said in the same week

During Round 2, I opened a build that had passed a lot of checks. I tried writing my own request. The engine seemed much more comfortable with our examples than with me. Text was out of place. I was supposed to put my name on this and show it to the judges, and I felt like crying.

I went back to the chat and wrote, “I have to win this.”

A little later, at 2:20 in the morning, I was explaining how I wanted the opening to feel. In the same message I was calculating how much we could finish by five or six and telling the AI assistants, “Act like you have full year.”

Five in the morning and a whole year. That was my sense of time by then.

I meant both things. I wanted to win badly. I also knew how it would feel to submit something, see the exact place where I’d let it go because the clock was running out, and know I’d had an idea for making it better.

## A friend asked me to go one by one

I’d spent so much time getting the brief, checklist, client questions and findings to work that I was quite proud to have them all on screen. A friend looked at it from the other side. He’d just put in a message. Why was he already being asked to understand four different parts of my application?

*Why can’t it go one by one?*

He was right. I knew where to look because I’d helped put everything there. He was seeing it for the first time.

Now you can paste a request and press **Review request**. The first thing you get is **Your brief**. We moved the buttons for copying questions and pasting replies off that first page. They belong together when you’re actually talking to the client. **Open full editor** is still there for the person who wants to check every line against the original.

My friend had a harder question, too. If somebody couldn’t describe what they needed in the first place, how would handing them a long list of blank questions help?

That’s where **Let AI decide** earned its place. Sometimes you need a starting point to disagree with. The important part is that the person on the other end can still tell who suggested it.

## I asked for a big entrance. Then I asked for quiet.

I went through motion references, wanted a wall of posters, wanted the title to come together out of dots, even imagined flying through a window into a house and walking from room to room.

We kept the camera journey. The thing you follow through it is one sentence.

> Build a modern website quickly.

First it’s on a sheet of paper. Then the words lift away. We know it’s a website. What does *modern* mean to this client? How many days is *quickly*? By the time the cards settle into a brief, you’ve seen why a launch date is still a question.

Look closely at the [dots in the title](../src/intro/glyphs.ts#L60-L65). They’re letters from a sample brief. Buried inside the name of the product is the question *“What date should the website go live?”*

![The BriefReady title assembled from the characters of a sample brief](briefready-title.png)

I wanted people to enjoy playing with those letters. I also wanted someone opening a client link to go straight to the questions. You can skip the whole introduction. Reduced motion is respected. I spent sleepless hours on an opening I’m perfectly happy for you to skip.

Inside the editor I had the opposite complaint. I remember saying the original request looked like it was filled with smoke. We’d made the most important words on the screen hard to read.

We went back to warm paper, dark ink and a coral action colour. The client’s words have their own typeface. Underlines change shape and come with labels so colour alone needn’t carry the meaning. Follow a quote and a short sweep shows you where to look. There’s a way back to the line you came from. On a small screen, that return trip matters.

## The three models were my idea. I was also their loudest critic.

I didn’t want a freelancer to have to find an API key before they could try my idea. I wanted the browser to do serious work on its own.

We built rules that could point to the exact characters in a message. Then we put three pretrained models to work on the device. **MiniLM** finds relevant passages. **DeBERTa** checks what the wording supports or contradicts. **RoBERTa** can pick out an answer in the original text.

When the results disappointed me, I remember starting to ask for an alternative, then stopping myself halfway through the question. I wanted to know *why these three were getting it wrong*.

Take “no login” and “a personal dashboard.” You can extract both perfectly and still leave a developer wondering how a customer gets to their own data. We taught the engine to put the two quotes together and ask. We tested paraphrases, challenged the labels, adjusted the rules and checked what the models were allowed to add. The [teacher loop](../gates/teacher/teacher-loop.mjs) gave us disagreements to investigate. A person still had to decide whether the engine or the answer key was wrong. Sometimes the right fix was to reject a very plausible answer.

Cloud refinement came later. It’s on by default for new reviews on the hosted app, with a switch to keep analysis local. I wanted **Why chosen** to explain a particular suggestion. A green light telling me a model was available couldn’t tell me who helped write that answer.

Even the green light took work. I wanted [all three local models and at least four of five cloud routes](../src/ui/readinessProof.ts) to pass. Two local and five cloud would give me the same total and hide a broken part of my idea. On a phone with less memory, RoBERTa can pass its check and then be released to make room. Calling that a failure would have us loading it again. We gave that state its own words, **Verified, released to save memory**.

## The percentage didn’t move

In one walkthrough I copied the questions, pasted a reply and looked at the brief. The data and the percentage hadn’t caught up. I’d spent all this time asking whether the AI could answer a question, and now a human had answered it and the product was barely acknowledging them.

A percentage is a very small thing to argue about until it’s your answer that didn’t count.

A client’s answer has to be able to replace an AI guess. A sentence the freelancer wrote by hand deserves protection. We needed to remember the difference. And if you change something in the full editor, the checklist, findings, questions and **What changed** all have to tell the same story.

Once, I went looking for the person who would sign off and **Point to it** showed me ₹25K. It had remembered my last selection. We made it start fresh for each field. If the name is missing, I can add it myself. I shouldn’t have to edit the client’s message and put words in their mouth to make my own software happy.

I kept going back to the button **Proceed: see what changed**. That wording makes a promise. We already had a before and after. I could still miss what I’d just removed. So we worked on type size, spacing and contrast, and gave **Launch**, **Later** and **Not included** their own places. If I move booking to phase two, I should be able to see what came out of the launch scope.

What counts as a change took just as much thought. If I change ₹25,000 to ₹25K, let me carry on. If I change it to ₹30,000, make me look again before I send it.

![A client replies “5 pages please”. The original request, proposed change and exact answer appear side by side.](briefready-reply.png)

## Let the client keep typing

One of my favourite decisions came from imagining two people working at the same time.

Say you’re on your phone. You’ve typed **Priya** as the person who will sign off. While you’re answering, I change the deadline question on my laptop.

Why should you have to type Priya again?

We made the live link stay the same. Edits sync to it automatically. You can keep the answers that still fit and revisit the ones affected by the change. On my side, I can see which version you answered. A clear answer to an unchanged open question can go straight into the brief with Undo. An answer to an old deadline waits for review.

Even the order of the buttons changed. I already know I’m going to WhatsApp. Why make me choose a sharing mode first? Now I pick **WhatsApp**, **Gmail** or **Email**, then choose plain questions or the interactive link. A reply like “1A, 2C” has to mean what those letters meant when I sent them, even if I’ve rearranged everything since.

At the end, **Finish review** puts the brief, PDF and AI options where you finish working. If I take the project into ChatGPT, Claude, Gemini or Grok, I want the next assistant to know what’s still open. I know first-hand how much work an AI can do on the strength of one badly worded instruction.

## 19 March 2027

That was a test date. We entered it in a mobile-sized browser, with the owner’s brief open in a separate desktop browser. Neither side was signed in. The brief updated. Version one became version two. We copied the brief and there it was.

**19 March 2027.**

Go back to the first sentence in the tour. All the models in the world could have made a very good guess about *quickly*. We’d finally made it easy for the person who wrote it to tell us what it meant.

## What changed for me

I owe a thank you to my friend for saying the screen was confusing while I was still admiring how much I’d managed to fit on it.

And to Claude, Gemini through Antigravity, and Codex. I call the three of you my trifecta. I was impatient. Sometimes I scolded you. I also watched an idea I could barely explain at two in the morning become something I could reach out and move with my finger. I know what a subscription costs. I have no idea how to put a price on what I learned working with you. Thank you, from the bottom of my heart.

Early on, when a build disappointed me, I could say *make it perfect* with a great deal of conviction. By the end I could say *change the deadline while she’s typing, keep Priya, show me which version she answered, and let me undo it*. I’d learned how to divide the work, have one assistant question another, and go back into the app myself when all three said we were done.

For days I’d been asking how to make three models better at understanding context. Somewhere along the way I got better at giving it.

That’s the change I’m proudest of. I can take it into every project after this one.

This wasn’t my first hackathon. It won’t be my last. I’m writing this before I know the result, and I’m glad I get to write it now.

I want to remember that I was already proud of myself before anybody told me where I placed.

**Thanmay BD** · 15 December 2026

---

[Try BriefReady](https://briefready-finals.pages.dev/) · [Read the decisions we made along the way](QUESTIONS_AND_ANSWERS.md) · [See who built what](../DISCLOSURE.md) · [Back to the project](../README.md)
