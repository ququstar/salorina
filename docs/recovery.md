# 改坏了怎么拉回来

本地把项目改坏、删错文件、或者提交乱掉时，用远端 `origin`（`ququstar/salorina`）恢复。
下面按「危险程度从低到高」排，**先试上面的**。

## 0. 先看清楚状态

```powershell
git status              # 哪些文件改了、哪些还没提交
git log --oneline -5    # 最近 5 个提交
git diff --stat         # 改了多少行
```

## 1. 未提交的改动先收起来（最安全）

```powershell
git stash            # 把没提交的改动收进抽屉，工作区变干净
git stash pop        # 用完想拿回来时
git stash list       # 看看抽屉里有几份
```

改坏之前先 stash，比任何 reset 都温和。

## 2. 只回退某几个文件

```powershell
git checkout origin/salt -- 路径/到/文件
```

（会丢掉这几个文件里**未提交**的改动，别的不受影响。）

## 3. 把某个提交撤掉（保留历史，推荐）

```powershell
git revert <提交号>
```

生成一个「反向提交」，历史不断，以后还能看出来发生了什么。已经推送到远端的错误，用这个。

## 4. 彻底回到远端状态（最后手段）

```powershell
git fetch origin
git reset --hard origin/salt
```

⚠️ **未提交的改动全部丢失**，且本地提交与远端不一致时会被抹掉。执行前先 `git stash` 或复制备份。

## 5. 远端本身也坏了

```powershell
git log origin/salt --oneline -10     # 远端最近提交
git revert <坏掉的提交号>
git push origin salt
```

## 恢复之后

```powershell
npm install          # 依赖没变可跳过
npx tsc --noEmit     # 类型检查
npm test             # 跑测试
```

## 保命习惯

- 动手前 `git status` 看一眼，脏了先 `git stash` 或 `git commit`；
- 大改之前 `git switch -c 临时分支名`，坏了直接丢分支；
- 别用 `git checkout -- .` 这种一把梭（它会把所有未提交改动丢掉，且不问你）。
