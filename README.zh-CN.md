[English](README.md)

# Design References

**说一种感觉，agent 去找参考。你留下对味的，它照着做。**

![Design References 的网站。白色页面上有三张老图片，每张都有一部分被取出来放在旁边：北斋版画里的闪电、一组连续照片里的一匹马、一本书封面上的字。](docs/pictures/website.zh-CN.png)

```sh
npx skills add yulunRyanw/design-references -g
```

不用注册，不用 API key。需要 Node 20 以上，还要一个能上网搜索、能看图的编程 agent。目前只在 Mac 上的 Claude Code 里测过。

装好以后输入 `/design-references`，或者直接说你想做什么、想要什么感觉：

> 帮我找找菜谱 App 的方向。慢一点，像手写的，有点乱也没关系。

完全没想法也行：

> 我不知道自己想要什么，帮我找点好的。

## 怎么用

**1. 留下对味的那几组。** agent 上网去找，把真实的图片和网站分成几组，放在你自己电脑上的一个页面里。单张图也可以点喜欢或不喜欢，理由想写就写。页面上的按钮目前是英文。

![agent 打开的选图页面。留下的那一组「Aquarium halls」外面有一圈深色的框，下面是「Rain on a garden pond」。](docs/pictures/keep.jpg)

**2. 它说出它的理解。** 哪句不对，划掉就行。然后它只问还没定的事。

**3. 在几个真实的首屏里选。** 做网站或 App 时，几个 agent 会照着你留下的参考，各做一个能用的首屏。文字都一样，但每一个由不同的参考来主导。你可以直接留下一个，也可以点出喜欢的部分，让它合在一起。

![一个浇水提醒 App 的四种首屏，都像旧植物图鉴：一株大的植物、一页三株、一张清单、一份索引。](docs/pictures/prototypes.jpg)

**4. 照着你选的那个做。** agent 会拿到一个 `DIRECTION.md`，里面有选中的首屏、颜色和尺寸、参考图，还有你的理由。做完以后，可以让它跟参考再对一遍。

每一步你都可以用自己的话说、让它重新找，或者交给它决定。一组都不喜欢的话，会换一个没看过上一轮的 agent 从头来。

## 它会慢慢懂你的品味

你在一个项目里的选择，它只当作猜测。换个项目还这么选，或者你直接说「我不要任何东西自动播放」，才会变成规则。你改了主意，规则也会走。

用得越久，它问得越少，还会带来你没接触过、但可能会喜欢的东西。这需要好几个项目的积累。

问它「你觉得我喜欢什么？」，就能看到它学到的一切，不对的可以改。

## 先知道这几件事

- **它用的是你 agent 的额度。** 做首屏最费，因为每一个都由一个单独的 agent 来做。说「只做一个」就能跳过。
- **所有东西都是你电脑上的普通文件。** agent 会读，所以内容会传给它背后的 AI 服务商，和它读的其他文件一样。
- **找来的图属于原作者。** 自己参考可以，别拿去发布。
- **要保密的项目，开头说一声。** 这个项目里的选择就不会被记住。

## 测过什么

这是早期版本。在 Mac 上用 Claude Code 和 Chromium，从头到尾跑通了。上面的例子都来自测试。目前有一个人在真实项目里从头用到尾，包括「在几个首屏里选」这一步。Codex、Cursor、Gemini CLI、Windows、真手机、Safari 和 Firefox 都还没试。你要是试了，[告诉我哪里坏了](https://github.com/yulunRyanw/design-references/issues)。

每一步的细节在 [How it works](docs/how-it-works.md)（英文）。

## 许可

[MIT](LICENSE)。顶部图片出自葛饰北斋、埃德沃德·迈布里奇和威廉·尼科尔森，都已进入公有领域。下面的照片来自 Unsplash 的 Simon Infanger、Declan Sun、Polina Kuzovkova，以及 Pexels 的 Cihan Yüce、Arun Photospot、Mitch Oram。
